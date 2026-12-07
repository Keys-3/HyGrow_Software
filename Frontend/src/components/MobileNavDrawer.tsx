import { BrandIcon } from './BrandIcon';
import { useMemo, useState, type ComponentRef, type RefObject } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  Platform,
} from 'react-native';
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import { usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  House,
  Bot,
  ShoppingBag,
  ShoppingCart,
  Boxes,
  ClipboardList,
  Settings,
  Sun,
  Moon,
  Camera,
  X,
  ChevronRight,
} from 'lucide-react-native';

import useAppStore from '../store/useAppStore';
import { useThemeColors, borderRadius, spacing, typography } from '../theme/theme';
import { getPrimaryNavigation, isPrimaryDestinationActive, settingsHref } from '../utils/appNavigation';
import { playSelectionHaptic } from '../utils/touchFeedback';
import { PressableScale } from './PressableScale';
import { useNavigationTransition } from './transitions/ScreenTransitionProvider';

const navIcons = { dashboard: House, ai: Bot, plants: Camera, inventory: Boxes, market: ShoppingBag, cart: ShoppingCart, orders: ClipboardList, settings: Settings };

interface MobileNavDrawerProps {
  width: number;
  progress: SharedValue<number>;
  closeButtonRef: RefObject<ComponentRef<typeof View> | null>;
  onClose: (haptic?: boolean) => void;
}

export function MobileNavDrawer({ width, progress, closeButtonRef, onClose }: MobileNavDrawerProps) {
  const pathname = usePathname();
  const navigateWithTransition = useNavigationTransition();
  const insets = useSafeAreaInsets();
  const user = useAppStore((state) => state.user);
  const farmerFeatures = useAppStore((state) => state.farmerFeatures);
  const isDarkMode = useAppStore((state) => state.isDarkMode);
  const toggleTheme = useAppStore((state) => state.toggleTheme);
  const [hoveredItem, setHoveredItem] = useState<string | null>(null);
  const themeColors = useThemeColors();
  const styles = useMemo(() => createStyles(themeColors, width), [themeColors, width]);
  const panelStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: (progress.value - 1) * width }],
  }));
  const backdropStyle = useAnimatedStyle(() => ({ opacity: progress.value * 0.55 }));

  if (!user) return null;

  const navItems = getPrimaryNavigation(user.role, farmerFeatures);
  const userInitial = (user.name || user.email || 'H').charAt(0).toUpperCase();

  const handleNavigate = (href: string, label: string, mode: 'sidebar' | 'section' = 'sidebar') => {
    playSelectionHaptic();
    onClose(false);
    navigateWithTransition(href, label, mode);
  };
  const close = () => onClose();

  return (
    <>
      <Animated.View style={[styles.backdrop, backdropStyle]}
        aria-hidden>
        <Pressable style={StyleSheet.absoluteFill} onPress={close} accessible={false} tabIndex={-1} />
      </Animated.View>

      <Animated.View style={[styles.drawerContainer, panelStyle]}
        role={Platform.OS === 'web' ? 'dialog' : undefined} aria-modal={Platform.OS === 'web' ? true : undefined}
        accessibilityLabel="Navigation menu" testID="mobile-drawer">
        {/* Drawer Header */}
        <View style={[styles.drawerHeader, { paddingTop: Math.max(spacing.xl, insets.top + spacing.sm) }]}>
          <View style={styles.brandRow}>
            <BrandIcon size={42} />
            <View style={styles.brandTextWrap}>
              <Text style={styles.brandTitle} numberOfLines={1}>HYGROW</Text>
              <View style={styles.liveBadge}>
                <View style={styles.livePulseDot} />
                <Text style={styles.liveBadgeText} numberOfLines={1}>SYSTEM ONLINE</Text>
              </View>
            </View>
          </View>

          <PressableScale
            ref={closeButtonRef}
            style={styles.closeBtn}
            onPress={close}
            activeScale={0.9}
            accessibilityRole="button"
            accessibilityLabel="Close drawer"
          >
            <X size={18} color={themeColors.textSecondary} />
          </PressableScale>
        </View>

        {/* Navigation Items List */}
        <ScrollView
          style={styles.navScrollView}
          contentContainerStyle={styles.navScrollContent}
          showsVerticalScrollIndicator={false}
        >
          <Text style={styles.sectionLabel}>NAVIGATION</Text>

          <View style={styles.navGroup} testID="mobile-primary-navigation">
            {navItems.map((item) => {
              const Icon = navIcons[item.key];
              const isActive = isPrimaryDestinationActive(item, pathname, user.role);
              const isHovered = hoveredItem === item.name;

              return (
                <PressableScale
                  key={item.name}
                  accessibilityRole="button"
                  onPress={() => handleNavigate(item.href, item.name, Platform.OS === 'web' && item.key === 'cart' ? 'section' : 'sidebar')}
                  onHoverIn={() => setHoveredItem(item.name)}
                  onHoverOut={() => setHoveredItem(null)}
                  activeScale={0.97}
                  style={[
                    styles.navItem,
                    isActive && styles.navItemActive,
                    isHovered && !isActive && styles.navItemHovered,
                  ]}
                  accessibilityLabel={item.name}
                  accessibilityState={{ selected: isActive }}
                >
                  <View
                    style={[
                      styles.iconWrap,
                      isActive && styles.iconWrapActive,
                      isHovered && !isActive && styles.iconWrapHovered,
                    ]}
                  >
                    <Icon
                      size={20}
                      color={
                        isActive
                          ? themeColors.adapt(themeColors.accent, '#FFFFFF')
                          : isHovered
                          ? themeColors.accent
                          : themeColors.textSecondary
                      }
                      strokeWidth={isActive ? 2.4 : 1.8}
                    />
                  </View>

                  <Text
                    style={[
                      styles.navText,
                      isActive && styles.navTextActive,
                      isHovered && !isActive && styles.navTextHovered,
                    ]}
                    numberOfLines={1}
                  >
                    {item.name}
                  </Text>

                  {isActive ? (
                    <View style={styles.activeDot} />
                  ) : (
                    <ChevronRight
                      size={15}
                      color={isHovered ? themeColors.text : themeColors.textMuted}
                      style={{ opacity: isHovered ? 0.8 : 0.3 }}
                    />
                  )}
                </PressableScale>
              );
            })}
          </View>
        </ScrollView>

        {/* Drawer Footer Controls */}
        <View style={[styles.drawerFooter, { paddingBottom: spacing.lg + insets.bottom }]}>
          {/* Theme Toggle Pill */}
          <PressableScale
            onPress={() => {
              playSelectionHaptic();
              toggleTheme();
            }}
            onHoverIn={() => setHoveredItem('theme')}
            onHoverOut={() => setHoveredItem(null)}
            activeScale={0.96}
            style={[
              styles.themeBtn,
              hoveredItem === 'theme' && styles.themeBtnHovered,
            ]}
            accessibilityRole="button"
            accessibilityLabel={`Switch to ${isDarkMode ? 'light' : 'dark'} mode`}
          >
            <View style={styles.themeIconCircle}>
              {isDarkMode ? (
                <Sun size={16} color={themeColors.accent} />
              ) : (
                <Moon size={16} color={themeColors.accent} />
              )}
            </View>
            <Text style={styles.themeBtnText}>
              {isDarkMode ? 'Light mode' : 'Dark mode'}
            </Text>
          </PressableScale>

          {/* User Profile Card */}
          <PressableScale style={styles.userCard} accessibilityRole="button" accessibilityLabel="Open Settings"
            onPress={() => handleNavigate(settingsHref, 'Settings')}>
            <View style={styles.avatarWrap}>
              <Text style={styles.avatarText}>{userInitial}</Text>
              <View style={styles.userStatusDot} />
            </View>
            <View style={styles.userInfo}>
              <Text style={styles.userName} numberOfLines={1}>
                {user.name || 'User'}
              </Text>
              <View style={styles.rolePill}>
                <Text style={styles.rolePillText}>{user.role || 'Member'}</Text>
              </View>
            </View>
          </PressableScale>
        </View>
      </Animated.View>
    </>
  );
}

const createStyles = (colors: ReturnType<typeof useThemeColors>, drawerWidth: number) =>
  StyleSheet.create({
    backdrop: {
      ...StyleSheet.absoluteFill,
      backgroundColor: '#000',
    },
    drawerContainer: {
      width: drawerWidth,
      height: '100%',
      backgroundColor: colors.surface,
      borderTopRightRadius: 28,
      borderBottomRightRadius: 28,
      borderRightWidth: 1,
      borderColor: colors.border,
      overflow: 'hidden',
      zIndex: 10,
      display: 'flex',
      flexDirection: 'column',
    },
    drawerHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
      paddingHorizontal: spacing.lg,
      paddingBottom: spacing.md,
      borderBottomWidth: 1,
      borderColor: colors.border,
    },
    brandRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      flex: 1,
      minWidth: 0,
    },
    brandTextWrap: {
      justifyContent: 'center',
      flex: 1,
      minWidth: 0,
    },
    brandTitle: {
      fontSize: 18,
      fontWeight: '800',
      color: colors.text,
      letterSpacing: -0.2,
    },
    liveBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      marginTop: 2,
    },
    livePulseDot: {
      width: 6,
      height: 6,
      borderRadius: 3,
      backgroundColor: '#22C55E',
    },
    liveBadgeText: {
      flexShrink: 1,
      fontSize: 12,
      fontWeight: '700',
      color: colors.accent,
      letterSpacing: 0.6,
    },
    closeBtn: {
      width: 48,
      height: 48,
      borderRadius: borderRadius.full,
      backgroundColor: colors.surfaceLight,
      borderWidth: 1,
      borderColor: colors.border,
      justifyContent: 'center',
      alignItems: 'center',
    },
    navScrollView: {
      flex: 1,
    },
    navScrollContent: {
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.lg,
    },
    sectionLabel: {
      fontSize: 12,
      fontWeight: '700',
      letterSpacing: 1,
      color: colors.textMuted,
      marginBottom: spacing.sm,
      paddingHorizontal: spacing.sm,
    },
    navGroup: {
      gap: 4,
    },
    navItem: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 10,
      paddingHorizontal: 12,
      borderRadius: borderRadius.lg,
      gap: 12,
      minHeight: 48,
      ...Platform.select({
        web: {
          cursor: 'pointer',
        },
      }),
    },
    navItemActive: {
      backgroundColor: colors.isDarkMode ? colors.surfaceLight : '#0E4F3B',
    },
    navItemHovered: {
      backgroundColor: colors.isDarkMode ? 'rgba(255, 255, 255, 0.07)' : 'rgba(14, 79, 59, 0.08)',
    },
    iconWrap: {
      width: 32,
      height: 32,
      borderRadius: borderRadius.md,
      justifyContent: 'center',
      alignItems: 'center',
      backgroundColor: colors.isDarkMode ? 'rgba(255, 255, 255, 0.04)' : 'rgba(14, 79, 59, 0.05)',
    },
    iconWrapActive: {
      backgroundColor: colors.isDarkMode ? colors.surfaceMuted : '#0B3E2F',
    },
    iconWrapHovered: {
      backgroundColor: colors.isDarkMode ? colors.surfaceLight : 'rgba(14, 79, 59, 0.15)',
    },
    navText: {
      ...typography.body,
      fontSize: 16,
      color: colors.textSecondary,
      fontWeight: '500',
      flex: 1,
    },
    navTextActive: {
      color: colors.isDarkMode ? colors.accent : '#FFFFFF',
      fontWeight: '700',
    },
    navTextHovered: {
      color: colors.text,
      fontWeight: '600',
    },
    activeDot: {
      width: 6,
      height: 6,
      borderRadius: 3,
      backgroundColor: colors.primary,
    },
    drawerFooter: {
      padding: spacing.md,
      borderTopWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceLight,
      gap: 10,
    },
    themeBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 8,
      paddingHorizontal: 12,
      borderRadius: borderRadius.md,
      gap: 10,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      minHeight: 48,
      ...Platform.select({
        web: {
          cursor: 'pointer',
        },
      }),
    },
    themeBtnHovered: {
      borderColor: colors.primary,
      backgroundColor: colors.primary + '10',
    },
    themeIconCircle: {
      width: 28,
      height: 28,
      borderRadius: 14,
      backgroundColor: colors.primary + '15',
      justifyContent: 'center',
      alignItems: 'center',
    },
    themeBtnText: {
      fontSize: 14,
      fontWeight: '600',
      color: colors.text,
    },
    userCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      padding: 6,
      borderRadius: borderRadius.md,
    },
    avatarWrap: {
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: colors.primary,
      justifyContent: 'center',
      alignItems: 'center',
      position: 'relative',
    },
    avatarText: {
      color: colors.adapt('#151515', '#FFFFFF'),
      fontWeight: '800',
      fontSize: 15,
    },
    userStatusDot: {
      position: 'absolute',
      right: 0,
      bottom: 0,
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: '#22C55E',
      borderWidth: 1.5,
      borderColor: colors.surface,
    },
    userInfo: {
      flex: 1,
      minWidth: 0,
    },
    userName: {
      fontSize: 15,
      fontWeight: '700',
      color: colors.text,
    },
    rolePill: {
      alignSelf: 'flex-start',
      marginTop: 2,
    },
    rolePillText: {
      fontSize: 12,
      color: colors.textMuted,
      fontWeight: '600',
      textTransform: 'uppercase',
      letterSpacing: 0.4,
    },
  });
