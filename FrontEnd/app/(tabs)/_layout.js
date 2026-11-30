import { BrandIcon } from '../../src/components/BrandIcon';
import { Redirect, Tabs, useIsFocused, usePathname, useRouter } from 'expo-router';
import { House, Menu, Moon, Sun } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { Platform, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Sidebar } from '../../src/components/Sidebar';
import { MobileNavDrawer } from '../../src/components/MobileNavDrawer';
import { PressableScale } from '../../src/components/PressableScale';
import AtmosphericBackground from '../../src/components/AtmosphericBackground';
import { SessionRestoreNotice } from '../../src/components/SessionRestoreNotice';
import { DashboardAlerts } from '../../src/components/DashboardAlerts';
import { TelemetrySourceIcon } from '../../src/components/TelemetrySourceIcon';
import useAuth from '../../src/hooks/useAuth';
import useAlerts from '../../src/hooks/useAlerts';
import { usePlantProfiles } from '../../src/hooks/usePlantProfiles';
import { useMultiSensorSets } from '../../src/hooks/useMultiSensorSets';
import { useThemeColors, borderRadius } from '../../src/theme/theme';
import useAppStore from '../../src/store/useAppStore';
import { DeviceDirectoryBootstrap } from '../../src/store/deviceDirectory';
import { usesCoolifyAccounts } from '../../src/services/coolifyAccount';

function LiveSensorConnection() {
  const { activeSet, activeSetAlerts, usingManagedDevices } = useMultiSensorSets();
  useAlerts(activeSetAlerts);
  return activeSet && !usingManagedDevices ? <LegacyPlantLogger /> : null;
}

function LegacyPlantLogger() {
  usePlantProfiles({ automaticLogging: true });
  return null;
}

function MobileDashboardIndicators() {
  const router = useRouter();
  const { activeSet, activeSetAlerts, activeTelemetry, loading, isOffline, stale, isLastKnown } = useMultiSensorSets();
  const live = activeTelemetry && !isOffline && !stale && !isLastKnown;
  const source = live ? activeTelemetry.source : isLastKnown ? 'saved' : loading ? 'loading' : 'offline';
  return <>
    {activeSet && <TelemetrySourceIcon source={source} />}
    <DashboardAlerts compact alerts={activeSetAlerts} deviceName={activeSet?.name}
      onAdjust={() => router.push('/settings')} />
  </>;
}

const webSceneStyles = StyleSheet.create({
  scene: { flex: 1 },
  hidden: { display: 'none' },
});

function WebTabScene({ children }) {
  const focused = useIsFocused();
  return <View style={[webSceneStyles.scene, !focused && webSceneStyles.hidden]}>{children}</View>;
}

export default function TabLayout() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const router = useRouter();
  const pathname = usePathname();
  const { user, isAuthenticated, authInitialized, authRestoreError, retryAuthRestore } = useAuth();
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const toggleTheme = useAppStore((state) => state.toggleTheme);
  const themeColors = useThemeColors();
  const styles = useMemo(() => createStyles(themeColors), [themeColors]);

  if (!authInitialized) {
    return <SessionRestoreNotice error={authRestoreError} retry={retryAuthRestore} />;
  }

  const canManageFarm = isAuthenticated && (user?.role === 'farmer' || user?.role === 'admin');
  const route = pathname.split('/')[1];
  if (usesCoolifyAccounts && ['market', 'orders', 'inventory', 'ai', 'plant-photo'].includes(route)) {
    return <Redirect href={isAuthenticated ? (canManageFarm ? '/dashboard' : '/settings') : '/login'} />;
  }
  const farmerRoute = ['dashboard', 'plants', 'plant-log', 'plant-start', 'plant-photo', 'ai', 'inventory', 'analytics', 'manage-devices'].includes(route);
  const signedInRoute = farmerRoute || route === 'orders' || route === 'settings';
  if (!isAuthenticated && signedInRoute) return <Redirect href="/login" />;
  if (farmerRoute && !canManageFarm) return <Redirect href="/market" />;
  const showDesktopNavigation = width >= 768;

  return (
    <View style={[styles.desktopContainer, {
      paddingTop: showDesktopNavigation ? insets.top : 0,
      paddingBottom: insets.bottom,
      paddingLeft: insets.left,
      paddingRight: insets.right,
    }]}>
      {showDesktopNavigation && isAuthenticated && (
        <View style={styles.desktopSidebarRail}><Sidebar /></View>
      )}
      <AtmosphericBackground style={styles.content} decorations={!['/dashboard', '/settings', '/manage-devices'].includes(pathname)}>
        {canManageFarm && <><DeviceDirectoryBootstrap /><LiveSensorConnection /></>}
        {!showDesktopNavigation && (
          <View style={[styles.mobileTopBar, { paddingTop: Math.max(insets.top, 8) }]}>
            <PressableScale
              style={styles.mobileMenuBtn}
              onPress={() => isAuthenticated ? setMobileDrawerOpen(true) : router.push('/home')}
              activeScale={0.92}
              accessibilityRole="button"
              accessibilityLabel={isAuthenticated ? 'Open navigation menu' : 'Home'}
            >
              {isAuthenticated ? <Menu size={22} color={themeColors.text} /> : <House size={20} color={themeColors.text} />}
            </PressableScale>
            <View style={styles.mobileBrandWrap}>
              <BrandIcon size={24} />
              <Text numberOfLines={1} style={styles.mobileBrandText}>HYGROW</Text>
            </View>
            <View style={styles.mobileHeaderActions}>
              {canManageFarm ? <MobileDashboardIndicators /> : <PressableScale
                style={styles.mobileThemeBtn}
                onPress={toggleTheme}
                activeScale={0.92}
                accessibilityRole="button"
                accessibilityLabel="Toggle appearance theme"
              >
                {themeColors.isDarkMode ? <Sun size={18} color={themeColors.primary} /> : <Moon size={18} color={themeColors.primary} />}
              </PressableScale>}
            </View>
          </View>
        )}
        <Tabs
          // The web tabs fallback retains inactive scenes. Hide them while preserving their state.
          screenLayout={Platform.OS === 'web' ? ({ children }) => <WebTabScene>{children}</WebTabScene> : undefined}
          backBehavior={Platform.OS === 'web' ? 'fullHistory' : undefined}
          screenOptions={{ headerShown: false, lazy: true, tabBarStyle: { display: 'none' }, sceneStyle: { backgroundColor: 'transparent' } }}
        >
          <Tabs.Protected guard={canManageFarm}>
            <Tabs.Screen name="dashboard" options={{ title: 'Dashboard' }} />
            <Tabs.Screen name="ai" options={{ title: 'AI Tools' }} />
            <Tabs.Screen name="plants" options={{ title: 'Plant Logs' }} />
            <Tabs.Screen name="plant-log" options={{ title: 'Crop log' }} />
            <Tabs.Screen name="plant-start" options={{ title: 'Start a crop' }} />
            <Tabs.Screen name="plant-photo" options={{ title: 'Add plant photo' }} />
            <Tabs.Screen name="manage-devices" options={{ title: 'Manage devices' }} />
          </Tabs.Protected>
          <Tabs.Screen name="market" options={{ title: 'Marketplace' }} />
          <Tabs.Protected guard={isAuthenticated}>
            <Tabs.Screen name="settings" options={{ title: 'Settings' }} />
            <Tabs.Screen name="orders" options={{ title: 'Orders' }} />
          </Tabs.Protected>
          <Tabs.Protected guard={canManageFarm}>
            <Tabs.Screen name="inventory" options={{ title: 'Inventory' }} />
            <Tabs.Screen name="analytics" />
          </Tabs.Protected>
        </Tabs>
        {!showDesktopNavigation && isAuthenticated && (
          <MobileNavDrawer visible={mobileDrawerOpen} onClose={() => setMobileDrawerOpen(false)} />
        )}
      </AtmosphericBackground>
    </View>
  );
}

const createStyles = (colors) => StyleSheet.create({
  desktopContainer: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: 'transparent',
    height: '100%',
    overflow: 'hidden',
  },
  desktopSidebarRail: {
    width: 82,
    position: 'relative',
    zIndex: 50,
    backgroundColor: colors.background,
  },
  content: {
    flex: 1,
    minWidth: 0,
  },
  mobileTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    zIndex: 40,
    ...Platform.select({
      web: {
        position: 'sticky',
        top: 0,
        boxShadow: '0 2px 10px rgba(0, 0, 0, 0.05)',
      },
    }),
  },
  mobileMenuBtn: {
      width: 44,
      height: 44,
    borderRadius: borderRadius.md,
    backgroundColor: colors.surfaceLight,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  mobileBrandWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
    minWidth: 0,
  },
  mobileBrandText: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.text,
    letterSpacing: 0.5,
    flexShrink: 1,
  },
  mobileHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  mobileThemeBtn: {
      width: 44,
      height: 44,
    borderRadius: borderRadius.md,
    backgroundColor: colors.surfaceLight,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
