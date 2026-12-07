import { BrandIcon } from '../../src/components/BrandIcon';
import { Redirect, Stack, Tabs, useIsFocused, usePathname, useRootNavigationState, useRouter } from 'expo-router';
import { House, Menu, Moon, Sun } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { Platform, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Sidebar } from '../../src/components/Sidebar';
import { AdminSection, adminSections } from '../../src/components/AdminSection';
import { MobileNavigationShell } from '../../src/components/MobileNavigationShell';
import { MarketCartProvider } from '../../src/components/MarketCart';
import { PressableScale } from '../../src/components/PressableScale';
import { SessionRestoreNotice } from '../../src/components/SessionRestoreNotice';
import { DashboardAlerts } from '../../src/components/DashboardAlerts';
import { DashboardLoadingSkeleton } from '../../src/components/DashboardLoadingSkeleton';
import { TelemetrySourceIcon } from '../../src/components/TelemetrySourceIcon';
import useAuth from '../../src/hooks/useAuth';
import useAlerts from '../../src/hooks/useAlerts';
import { useMultiSensorSets } from '../../src/hooks/useMultiSensorSets';
import { useThemeColors, borderRadius } from '../../src/theme/theme';
import useAppStore from '../../src/store/useAppStore';
import { DeviceDirectoryBootstrap } from '../../src/store/deviceDirectory';
import { useDetailScreenTransition, useOpenDeviceScreen } from '../../src/components/transitions/ScreenTransitionProvider';
import { getDesktopSidebarMetrics, hasStackHistory, isPrimarySectionRoot } from '../../src/utils/appNavigation';
import { playSelectionHaptic } from '../../src/utils/touchFeedback';

function LiveSensorConnection() {
  const { activeSet, activeSetAlerts, measuredAlertKeys, deviceId } = useMultiSensorSets();
  useAlerts(activeSetAlerts, measuredAlertKeys, activeSet && deviceId ? activeSet.id + ':' + deviceId : '',
    activeSet?.activePlantId ?? activeSet?.crop ?? '');
  return null;
}

function MobileDashboardIndicators() {
  const openDeviceScreen = useOpenDeviceScreen();
  const { activeSet, activeSetAlerts, loading, switchingTo, isLastKnown, localError, source: readingSource } = useMultiSensorSets();
  const live = readingSource === 'local' || readingSource === 'cloud';
  const source = live ? readingSource : loading ? 'loading' : isLastKnown ? 'saved' : 'offline';
  return <>
    {activeSet && <TelemetrySourceIcon source={source} managedDevice localError={localError}
      switchingTo={switchingTo} offline={!live && !loading && !switchingTo} />}
    <DashboardAlerts compact alerts={activeSetAlerts} deviceName={activeSet?.name}
      onAdjust={() => activeSet?.deviceId
        ? openDeviceScreen('/device-thresholds', activeSet.deviceId)
        : openDeviceScreen('/manage-devices')} />
  </>;
}

const webSceneStyles = StyleSheet.create({
  scene: { flex: 1 },
  hidden: { display: 'none' },
});

function WebTabScene({ children }) {
  const focused = useIsFocused();
  return <View dataSet={focused ? { hygrowFocusedScene: 'true' } : undefined}
    style={[webSceneStyles.scene, !focused && webSceneStyles.hidden]}>{children}</View>;
}

export default function TabLayout() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const router = useRouter();
  const pathname = usePathname();
  const navigation = useRootNavigationState();
  const isFocused = useIsFocused();
  const { user, isAuthenticated, authInitialized, authRestoreError, retryAuthRestore } = useAuth();
  const detailTransition = useDetailScreenTransition();
  const [adminFilters, setAdminFilters] = useState(null);
  const toggleTheme = useAppStore((state) => state.toggleTheme);
  const themeColors = useThemeColors();
  const styles = useMemo(() => createStyles(themeColors), [themeColors]);
  const showDesktopNavigation = width >= 768;
  const shell = navigation?.routes[navigation.index]?.state;
  const activeScreen = shell?.routes[shell.index];
  const isDrawerRoot = shell?.index === 0 && !hasStackHistory(shell)
    && isPrimarySectionRoot(pathname, user?.role)
    && !activeScreen?.params?.section && activeScreen?.params?.view !== 'trends';
  const route = pathname.split('/')[1];

  if (!authInitialized) {
    return route === 'dashboard' && !showDesktopNavigation && !authRestoreError ? <DashboardLoadingSkeleton withHeader />
      : <SessionRestoreNotice error={authRestoreError} retry={retryAuthRestore} />;
  }

  const canManageFarm = isAuthenticated && user?.role === 'farmer';
  const isAdmin = isAuthenticated && user?.role === 'admin';
  const canViewFarm = canManageFarm || isAdmin;
  if (route === 'plant-photo' && !isAdmin) {
    return <Redirect href={isAuthenticated ? (canManageFarm ? '/dashboard' : '/settings') : '/login'} />;
  }
  const farmerRoute = ['dashboard', 'plants', 'plant-log', 'plant-start', 'plant-photo', 'ai', 'inventory', 'analytics', 'manage-devices', 'device-thresholds'].includes(route);
  const signedInRoute = farmerRoute || route === 'orders' || route === 'settings';
  if (!isAuthenticated && signedInRoute) return <Redirect href="/login" />;
  if (farmerRoute && !canViewFarm) return <Redirect href="/market" />;
  const isWeb = Platform.OS === 'web';
  const AppNavigator = isWeb ? Tabs : Stack;
  const selectedAccounts = adminFilters?.owner === user?.id ? adminFilters?.sections : undefined;
  const renderScene = ({ children, route: screen }) => {
    const section = isAdmin ? (screen?.name === 'device-thresholds' && screen.params?.returnTo === 'dashboard'
      ? 'dashboard' : adminSections[screen?.name]) : undefined;
    const content = section ? (
      <AdminSection key={user.id + ':' + section} adminId={user.id} section={section} screenName={screen.name}
        selected={selectedAccounts?.[section]}
        onSelect={account => setAdminFilters(current => ({
          owner: user.id,
          sections: {
            ...Object.fromEntries(Object.entries(current?.owner === user.id ? current.sections : {}).map(([name, previous]) =>
              [name, account && previous?.uid === account.uid ? { ...previous, ...account } : previous])),
            [section]: account,
          },
        }))}>{children}</AdminSection>
    ) : children;
    return isWeb ? <WebTabScene>{content}</WebTabScene> : content;
  };
  const navigatorProps = isWeb ? {
    // Web preserves inactive scenes and includes each visit in browser history.
    screenLayout: renderScene,
    backBehavior: 'fullHistory',
    screenOptions: { headerShown: false, lazy: true, tabBarStyle: { display: 'none' }, sceneStyle: { backgroundColor: 'transparent' } },
  } : {
    ...(isAdmin && { screenLayout: renderScene }),
    screenOptions: {
      headerShown: false,
      gestureEnabled: true,
      contentStyle: { backgroundColor: 'transparent' },
      ...detailTransition,
    },
  };

  const renderShell = (openDrawer, drawerExpanded) => (
    <View style={[styles.desktopContainer, {
      paddingTop: showDesktopNavigation ? insets.top : 0,
      // Let the dashboard scroll behind the home indicator and inset its last card.
      paddingBottom: pathname === '/dashboard' ? 0 : insets.bottom,
      paddingLeft: insets.left,
      paddingRight: insets.right,
    }]}>
      {showDesktopNavigation && isAuthenticated && (
        <View style={[styles.desktopSidebarRail, { width: getDesktopSidebarMetrics(width).reservedWidth }]}>
          <Sidebar />
        </View>
      )}
      <View style={[styles.content, showDesktopNavigation && styles.desktopWorkspace]}>
        {canManageFarm && <><DeviceDirectoryBootstrap /><LiveSensorConnection /></>}
        {!showDesktopNavigation && (
          <View style={[styles.mobileTopBar, { paddingTop: Math.max(insets.top, 8) }]}
            {...(isWeb && { dataSet: { hygrowGlassChrome: 'true' } })}>
            <PressableScale
              style={styles.mobileMenuBtn}
              onPress={() => isAuthenticated ? openDrawer() : router.push('/')}
              activeScale={0.92}
              accessibilityRole="button"
              accessibilityLabel={isAuthenticated ? 'Open navigation menu' : isWeb ? 'HyGrow website home' : 'Back to welcome'}
              accessibilityState={isAuthenticated ? { expanded: drawerExpanded } : undefined}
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
                onPress={() => {
                  playSelectionHaptic();
                  toggleTheme();
                }}
                activeScale={0.92}
                accessibilityRole="button"
                accessibilityLabel="Toggle appearance theme"
              >
                {themeColors.isDarkMode ? <Sun size={18} color={themeColors.accent} /> : <Moon size={18} color={themeColors.accent} />}
              </PressableScale>}
            </View>
          </View>
        )}
        <AppNavigator {...navigatorProps}>
          <AppNavigator.Protected guard={canViewFarm}>
            <AppNavigator.Screen name="dashboard" options={{ title: 'Dashboard' }} />
            <AppNavigator.Screen name="ai" options={{ title: 'AI Tools' }} />
            <AppNavigator.Screen name="plants" options={{ title: 'Plant Logs' }} />
            <AppNavigator.Screen name="plant-log" options={{ title: 'Crop log' }} />
            <AppNavigator.Screen name="plant-start" options={{ title: 'Start a crop' }} />
            <AppNavigator.Screen name="plant-photo" options={{ title: 'Add plant photo' }} />
            <AppNavigator.Screen name="manage-devices" options={{ title: 'Manage devices' }} />
            <AppNavigator.Screen name="manage-devices/[deviceId]" options={{ title: 'Device details' }} />
            <AppNavigator.Screen name="device-thresholds" options={{ title: 'Sensor limits' }} />
          </AppNavigator.Protected>
          <AppNavigator.Screen name="market" options={{ title: 'Marketplace' }} />
          <AppNavigator.Protected guard={isAuthenticated}>
            <AppNavigator.Screen name="settings" options={{ title: 'Settings' }} />
            <AppNavigator.Screen name="orders" options={{ title: 'Orders' }} />
          </AppNavigator.Protected>
          <AppNavigator.Protected guard={canViewFarm}>
            <AppNavigator.Screen name="inventory" options={{ title: 'Inventory' }} />
            <AppNavigator.Screen name="analytics" />
          </AppNavigator.Protected>
        </AppNavigator>
      </View>
    </View>
  );

  return (
    <MarketCartProvider key={(isAuthenticated && user?.id) || 'guest'}>
      <MobileNavigationShell enabled={!showDesktopNavigation && isAuthenticated && isFocused} canSwipeOpen={isDrawerRoot}
        keepSectionOnBack={showDesktopNavigation && isAuthenticated && isFocused && isDrawerRoot}>
        {renderShell}
      </MobileNavigationShell>
    </MarketCartProvider>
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
    position: 'relative',
    zIndex: 50,
  },
  desktopWorkspace: { marginVertical: 12, marginRight: 12, borderRadius: 24, borderWidth: 1, borderColor: colors.border },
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
