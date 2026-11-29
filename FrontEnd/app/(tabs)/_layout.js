import SafeImage from '../../src/components/SafeImage';
import { Redirect, Tabs, useIsFocused, usePathname, useRouter } from 'expo-router';
import { House, Menu, Moon, Sun } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { Platform, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Sidebar } from '../../src/components/Sidebar';
import { MobileNavDrawer } from '../../src/components/MobileNavDrawer';
import { PressableScale } from '../../src/components/PressableScale';
import AtmosphericBackground from '../../src/components/AtmosphericBackground';
import SkeletonLoader from '../../src/components/SkeletonLoader';
import useAuth from '../../src/hooks/useAuth';
import useSensorData from '../../src/hooks/useSensorData';
import useAlerts from '../../src/hooks/useAlerts';
import { usePlantProfiles } from '../../src/hooks/usePlantProfiles';
import { useThemeColors, borderRadius } from '../../src/theme/theme';
import useAppStore from '../../src/store/useAppStore';

function LiveSensorConnection() {
  const { current, stale } = useSensorData();
  useAlerts(current, stale);
  usePlantProfiles({ automaticLogging: true });
  return null;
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
  const { user, isAuthenticated, authInitialized } = useAuth();
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const toggleTheme = useAppStore((state) => state.toggleTheme);
  const themeColors = useThemeColors();
  const styles = useMemo(() => createStyles(themeColors), [themeColors]);

  if (!authInitialized) {
    return (
      <View style={styles.loadingContainer} accessibilityState={{ busy: true }}>
        <SkeletonLoader width={140} height={20} />
        <Text style={styles.loadingText} accessibilityLiveRegion="polite">Restoring session…</Text>
      </View>
    );
  }

  const canManageFarm = isAuthenticated && (user?.role === 'farmer' || user?.role === 'admin');
  const route = pathname.split('/')[1];
  const farmerRoute = ['dashboard', 'plants', 'ai', 'inventory', 'analytics'].includes(route);
  const signedInRoute = farmerRoute || route === 'orders' || route === 'settings';
  if (!isAuthenticated && signedInRoute) return <Redirect href="/login" />;
  if (farmerRoute && !canManageFarm) return <Redirect href="/market" />;
  const showDesktopNavigation = width >= 768;

  return (
    <View style={styles.desktopContainer}>
      {showDesktopNavigation && isAuthenticated && (
        <View style={styles.desktopSidebarRail}><Sidebar /></View>
      )}
      <AtmosphericBackground style={styles.content}>
        {canManageFarm && <LiveSensorConnection />}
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
              <SafeImage source={require('../../assets/images/logo.png')} style={styles.mobileLogo} resizeMode="contain" />
              <Text style={styles.mobileBrandText}>HYGROW</Text>
            </View>
            <PressableScale
              style={styles.mobileThemeBtn}
              onPress={toggleTheme}
              activeScale={0.92}
              accessibilityRole="button"
              accessibilityLabel="Toggle appearance theme"
            >
              {themeColors.isDarkMode ? <Sun size={18} color={themeColors.primary} /> : <Moon size={18} color={themeColors.primary} />}
            </PressableScale>
          </View>
        )}
        <Tabs
          // The web tabs fallback retains inactive scenes. Hide them while preserving their state.
          screenLayout={Platform.OS === 'web' ? ({ children }) => <WebTabScene>{children}</WebTabScene> : undefined}
          screenOptions={{ headerShown: false, lazy: true, tabBarStyle: { display: 'none' }, sceneStyle: { backgroundColor: 'transparent' } }}
        >
          <Tabs.Protected guard={canManageFarm}>
            <Tabs.Screen name="dashboard" options={{ title: 'Dashboard' }} />
            <Tabs.Screen name="plants" options={{ title: 'Plant Logs' }} />
            <Tabs.Screen name="ai" options={{ title: 'AI Tools' }} />
            <Tabs.Screen name="inventory" options={{ title: 'Inventory' }} />
            <Tabs.Screen name="analytics" options={{ title: 'Analytics' }} />
          </Tabs.Protected>
          <Tabs.Screen name="market" options={{ title: 'Market' }} />
          <Tabs.Protected guard={isAuthenticated}>
            <Tabs.Screen name="orders" options={{ title: 'Orders' }} />
            <Tabs.Screen name="settings" options={{ title: 'Settings' }} />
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
  loadingContainer: {
    flex: 1,
    backgroundColor: colors.background,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    marginTop: 12,
    color: colors.textSecondary,
    fontSize: 15,
  },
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
    width: 40,
    height: 40,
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
  },
  mobileLogo: {
    width: 24,
    height: 24,
  },
  mobileBrandText: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.text,
    letterSpacing: 0.5,
  },
  mobileThemeBtn: {
    width: 40,
    height: 40,
    borderRadius: borderRadius.md,
    backgroundColor: colors.surfaceLight,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
