import { BrandIcon } from './BrandIcon';
import { usePathname } from 'expo-router';
import {
  Bot,
  House,
  Settings,
  ShoppingCart,
  Sun,
  Moon,
  Camera,
} from 'lucide-react-native';
import { Platform, Pressable, StyleSheet, Text, useWindowDimensions, View, type GestureResponderEvent } from 'react-native';
import { useEffect, useMemo, useState } from 'react';

import useAppStore from '../store/useAppStore';
import { useThemeColors } from '../theme/theme';
import { getPrimaryNavigation, isPrimaryDestinationActive } from '../utils/appNavigation';
import { useNavigationTransition } from './transitions/ScreenTransitionProvider';

const navIcons = { dashboard: House, ai: Bot, plants: Camera, market: ShoppingCart, settings: Settings };
const isWeb = Platform.OS === 'web';
const itemSize = 44;

interface SidebarProps {
  isCollapsed?: boolean;
}

interface FloatingTooltipProps {
  visible: boolean;
  title: string;
  description?: string;
  isActive?: boolean;
  styles: any;
}

function FloatingTooltip({ visible, title, description, isActive, styles }: FloatingTooltipProps) {
  if (Platform.OS !== 'web' && !visible) {
    return null;
  }

  return (
    <View
      aria-hidden
      style={[
        styles.floatingTooltip,
        {
          opacity: visible ? 1 : 0,
          transform: [
            { translateX: visible ? 0 : -8 },
            { translateY: -25 },
          ],
          pointerEvents: 'none' as const,
        },
      ]}
    >
      <View style={styles.tooltipPointer} />
      <View style={styles.tooltipSheen} />
      <View style={styles.tooltipContent}>
        <View style={styles.tooltipHeaderRow}>
          <Text style={styles.tooltipTitle} numberOfLines={1}>
            {title}
          </Text>
          {isActive && (
            <View style={styles.tooltipActiveBadge}>
              <View style={styles.tooltipActiveDot} />
              <Text style={styles.tooltipActiveText}>ACTIVE</Text>
            </View>
          )}
        </View>
        {description ? (
          <Text style={styles.tooltipDesc} numberOfLines={1}>
            {description}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

export function Sidebar({ isCollapsed: _unused }: SidebarProps) {
  const pathname = usePathname();
  const navigateWithTransition = useNavigationTransition();
  const { height } = useWindowDimensions();
  const user = useAppStore((state) => state.user);
  const farmerFeatures = useAppStore((state) => state.farmerFeatures);
  const isDarkMode = useAppStore((state) => state.isDarkMode);
  const toggleTheme = useAppStore((state) => state.toggleTheme);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [keyboardFocusLabel, setKeyboardFocusLabel] = useState<string | null>(null);
  const [touchFocusLabel, setTouchFocusLabel] = useState<string | null>(null);
  const themeColors = useThemeColors();

  useEffect(() => {
    const clearLabels = () => {
      setHoveredKey(null);
      setKeyboardFocusLabel(null);
      setTouchFocusLabel(null);
    };

    clearLabels();
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') clearLabels();
    };

    window.addEventListener('blur', clearLabels);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('blur', clearLabels);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [pathname]);

  const styles = useMemo(() => createStyles(themeColors), [themeColors]);

  if (!user) {
    return null;
  }

  const navItems = getPrimaryNavigation(user.role, farmerFeatures);
  const activeIndex = navItems.findIndex(item => isPrimaryDestinationActive(item, pathname));
  const itemGap = isWeb && height <= 700 ? 4 : 8;
  const home = navItems[0];
  const accountHref = '/settings?section=account';
  const userInitial = (user.name || user.email || 'H').charAt(0).toUpperCase();
  const magnifierLabel = touchFocusLabel ?? hoveredKey ?? keyboardFocusLabel;

  const navigate = (event: GestureResponderEvent, href: string, name: string, mode: 'sidebar' | 'section' = 'sidebar') => {
    if (isWeb && event) {
      const { altKey, button, ctrlKey, metaKey, shiftKey } = event as unknown as MouseEvent;
      if (altKey || ctrlKey || metaKey || shiftKey || (button != null && button !== 0)) return;
      event.preventDefault();
    }
    navigateWithTransition(href, name, mode);
  };

  return (
    <View style={styles.floatingContainer} {...(isWeb && { dataSet: { hygrowRail: 'true' } })}>
      {/* Brand Header */}
      <View style={styles.header}>
        <Pressable
          accessibilityRole={isWeb && home ? 'link' : 'button'}
          accessibilityLabel={home ? `HyGrow home, ${home.name}` : 'HyGrow'}
          onPress={home ? event => navigate(event, home.href, home.name) : undefined}
          onHoverIn={() => setHoveredKey('brand')}
          onHoverOut={() => setHoveredKey(null)}
          onFocus={() => setHoveredKey('brand')}
          onBlur={() => setHoveredKey(null)}
          style={styles.logoBtn}
          {...(isWeb && home && { href: home.href, dataSet: { hygrowRailAction: 'true' } })}
        >
          <View style={styles.logoBadge}>
            <BrandIcon size={40} />
            <View style={styles.logoOnlineDot} />
          </View>

          <FloatingTooltip
            visible={hoveredKey === 'brand'}
            title="HYGROW OS"
            description="Automated Hydroponics Platform"
            styles={styles}
          />
        </Pressable>
      </View>

      {/* Navigation List - Fixed icons-only with textured floating section boxes */}
      <View style={styles.navContainer}>
        <View
          style={[styles.navGroup, { gap: itemGap }]}
          role={isWeb ? 'navigation' : undefined}
          accessibilityLabel="Primary navigation"
          testID="desktop-primary-navigation"
        >
          {isWeb && activeIndex >= 0 && (
            <View aria-hidden pointerEvents="none" testID="desktop-sidebar-selection"
              style={{ transform: [{ translateY: activeIndex * (itemSize + itemGap) + 13 }] }} />
          )}
          {navItems.map((item, index) => {
            const Icon = navIcons[item.key];
            const isActive = index === activeIndex;
            const isTop = magnifierLabel === item.name;

            return (
                <Pressable
                  key={item.name}
                  accessibilityRole={isWeb ? 'link' : 'button'}
                  accessibilityLabel={item.name}
                  accessibilityState={isWeb ? undefined : { selected: isActive }}
                  aria-current={isWeb && isActive ? 'page' : undefined}
                  onPress={event => navigate(event, item.href, item.name)}
                  onHoverIn={() => setHoveredKey(item.name)}
                  onHoverOut={() => setHoveredKey((current) => current === item.name ? null : current)}
                  onFocus={(event) => {
                    if (Platform.OS !== 'web' || (event.currentTarget as unknown as HTMLElement).matches(':focus-visible')) {
                      setKeyboardFocusLabel(item.name);
                    }
                  }}
                  onBlur={() => setKeyboardFocusLabel((current) => current === item.name ? null : current)}
                  onPressIn={() => setTouchFocusLabel(item.name)}
                  onPressOut={() => setTouchFocusLabel(null)}
                  style={StyleSheet.flatten([
                    styles.navItem,
                    { zIndex: isTop ? 30 : 1 },
                  ])}
                  {...(isWeb && {
                    dataSet: { hygrowRailItem: 'true', hgHighlighted: isTop ? 'true' : undefined },
                    href: item.href,
                  })}
                >
                  <View
                    style={[
                      styles.iconWrap,
                      isTop && styles.iconWrapTop,
                      !isTop && isActive && styles.iconWrapActive,
                      Platform.select({
                        web: {
                          boxShadow: 'none',
                        } as any,
                        default: {},
                      }),
                    ]}
                    {...(isWeb && { dataSet: { hygrowRailIcon: 'true' } })}
                  >
                    <Icon
                      size={20}
                      width={20}
                      height={20}
                      color={
                        isWeb ? 'currentColor' : isTop || isActive
                          ? '#FFFFFF'
                          : themeColors.textSecondary
                      }
                      strokeWidth={isTop || isActive ? 2.4 : 1.9}
                    />
                  </View>

                  <View
                    aria-hidden
                    pointerEvents="none"
                    style={[
                      styles.magnifyLabel,
                      {
                        left: 56,
                        opacity: isTop ? 1 : 0,
                        transform: [{ translateX: isTop ? 0 : -8 }],
                        zIndex: isTop ? 40 : 2,
                      },
                    ]}
                    {...(isWeb && { dataSet: { hygrowRailLabel: 'true', hgShown: isTop ? 'true' : undefined } })}
                  >
                    <View style={styles.magnifyLabelArrow} />
                    <Text style={styles.magnifyLabelText} numberOfLines={1}>{item.name}</Text>
                  </View>
                </Pressable>
            );
          })}
        </View>
      </View>

      {/* Footer Controls: Theme Toggle & User Avatar */}
      <View style={styles.footer}>
        <Pressable
          onPress={toggleTheme}
          onHoverIn={() => setHoveredKey('theme')}
          onHoverOut={() => setHoveredKey(null)}
          onFocus={() => setHoveredKey('theme')}
          onBlur={() => setHoveredKey(null)}
          accessibilityRole="button"
          accessibilityLabel={`Switch to ${isDarkMode ? 'light' : 'dark'} theme`}
          {...(isWeb && { dataSet: { hygrowRailAction: 'true' } })}
          style={({ pressed }) => [
            styles.themeButton,
            hoveredKey === 'theme' && styles.themeButtonHovered,
            pressed && styles.themeButtonPressed,
          ]}
        >
          <View key={isDarkMode ? 'light' : 'dark'} {...(isWeb && { dataSet: { hygrowRailThemeGlyph: 'true' } })}>
            {isDarkMode ? <Sun size={20} color={themeColors.primary} /> : <Moon size={18} color={themeColors.primary} />}
          </View>

          <FloatingTooltip
            visible={hoveredKey === 'theme'}
            title={isDarkMode ? 'Light Mode' : 'Dark Mode'}
            description={`Switch to ${isDarkMode ? 'light daylight' : 'dark night'} theme`}
            styles={styles}
          />
        </Pressable>

        <Pressable
          accessibilityRole={isWeb ? 'link' : 'button'}
          accessibilityLabel="Account settings"
          onPress={event => navigate(event, accountHref, 'Account', 'section')}
          onHoverIn={() => setHoveredKey('user')}
          onHoverOut={() => setHoveredKey(null)}
          onFocus={() => setHoveredKey('user')}
          onBlur={() => setHoveredKey(null)}
          style={styles.userCard}
          {...(isWeb && { href: accountHref, dataSet: { hygrowRailAction: 'true' } })}
        >
          <View style={styles.avatarWrap}>
            <Text style={styles.avatarText}>{userInitial}</Text>
            <View style={styles.userStatusDot} />
          </View>

          <FloatingTooltip
            visible={hoveredKey === 'user'}
            title={user.name || 'User Profile'}
            description={`${(user.role || 'Member').toUpperCase()} • HyGrow System`}
            styles={styles}
          />
        </Pressable>
      </View>
    </View>
  );
}

const createStyles = (colors: any) =>
  StyleSheet.create({
    floatingContainer: {
      position: Platform.OS === 'web' ? 'fixed' : 'absolute',
      left: 14,
      top: 32,
      bottom: 32,
      width: 68,
      borderRadius: 999,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      zIndex: 100,
      overflow: 'visible',
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'space-between',
      alignItems: 'center',
      ...Platform.select({
        web: {
          boxShadow: colors.isDarkMode
            ? '0 12px 32px rgba(0, 0, 0, 0.6), 0 0 0 1px rgba(255, 255, 255, 0.05)'
            : '0 12px 32px rgba(14, 79, 59, 0.12), 0 0 0 1px rgba(14, 79, 59, 0.08)',
        } as any,
        default: {
          elevation: 12,
        },
      }),
    },
    header: {
      width: '100%',
      alignItems: 'center',
      paddingTop: 8,
      paddingBottom: 8,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
      position: 'relative',
      overflow: 'visible',
    },
    logoBtn: {
      width: itemSize,
      height: itemSize,
      alignItems: 'center',
      justifyContent: 'center',
      position: 'relative',
      overflow: 'visible',
    },
    logoBadge: {
      width: 40,
      height: 40,
      position: 'relative',
    },
    logoOnlineDot: {
      position: 'absolute',
      right: -2,
      top: -2,
      width: 9,
      height: 9,
      borderRadius: 5,
      backgroundColor: '#22C55E',
      borderWidth: 1.5,
      borderColor: colors.surface,
    },
    navContainer: {
      flex: 1,
      width: '100%',
      paddingVertical: 4,
      alignItems: 'center',
      justifyContent: 'center',
      position: 'relative',
      overflow: 'visible',
    },
    navGroup: {
      alignItems: 'center',
      width: '100%',
      position: 'relative',
      overflow: 'visible',
    },
    navItem: {
      width: itemSize,
      height: itemSize,
      borderRadius: 999,
      justifyContent: 'center',
      alignItems: 'center',
      position: 'relative',
      overflow: 'visible',
      backgroundColor: 'transparent',
      ...Platform.select({
        web: {
          cursor: 'pointer',
        } as any,
      }),
    },
    iconWrap: {
      width: itemSize,
      height: itemSize,
      borderRadius: 999,
      position: 'absolute',
      justifyContent: 'center',
      alignItems: 'center',
      backgroundColor: 'transparent',
    },
    iconWrapTop: {
      backgroundColor: colors.isDarkMode ? '#3FB67F' : '#0E4F3B',
      ...Platform.select({
        web: { boxShadow: 'none' } as any,
        default: { elevation: 8 },
      }),
    },
    iconWrapActive: {
      backgroundColor: colors.isDarkMode ? '#3FB67F' : '#0E4F3B',
    },
    magnifyLabel: {
      position: 'absolute',
      top: 3,
      height: 38,
      paddingHorizontal: 18,
      borderRadius: 99,
      backgroundColor: colors.isDarkMode ? '#35513F' : '#A9BD9B',
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'visible',
      ...Platform.select({
        web: {
          whiteSpace: 'nowrap',
        } as any,
      }),
    },
    magnifyLabelArrow: {
      position: 'absolute',
      left: -5,
      top: 14,
      width: 10,
      height: 10,
      borderRadius: 2,
      backgroundColor: colors.isDarkMode ? '#35513F' : '#A9BD9B',
      transform: [{ rotate: '45deg' }],
    },
    magnifyLabelText: {
      color: colors.isDarkMode ? '#EAF2EC' : '#0E4F3B',
      fontSize: 15,
      lineHeight: 18,
      fontWeight: '700',
      fontFamily: Platform.OS === 'web' ? 'Manrope' : undefined,
      zIndex: 1,
      ...Platform.select({ web: { whiteSpace: 'nowrap' } as any }),
    },
    footer: {
      width: '100%',
      paddingVertical: 6,
      alignItems: 'center',
      gap: 6,
      borderTopWidth: 1,
      borderTopColor: colors.border,
      backgroundColor: colors.surfaceLight,
      borderBottomLeftRadius: 34,
      borderBottomRightRadius: 34,
      position: 'relative',
      overflow: 'visible',
    },
    themeButton: {
      width: itemSize,
      height: itemSize,
      borderRadius: 12,
      backgroundColor: colors.isDarkMode ? 'rgba(255, 255, 255, 0.06)' : 'rgba(14, 79, 59, 0.08)',
      justifyContent: 'center',
      alignItems: 'center',
      position: 'relative',
      overflow: 'visible',
      ...Platform.select({
        web: {
          cursor: 'pointer',
        } as any,
      }),
    },
    themeButtonHovered: {
      backgroundColor: colors.isDarkMode ? 'rgba(255, 255, 255, 0.12)' : 'rgba(14, 79, 59, 0.14)',
    },
    themeButtonPressed: {
      opacity: 0.8,
    },
    userCard: {
      width: itemSize,
      height: itemSize,
      justifyContent: 'center',
      alignItems: 'center',
      position: 'relative',
      overflow: 'visible',
      ...Platform.select({
        web: {
          cursor: 'pointer',
        } as any,
      }),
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
      color: '#FFFFFF',
      fontWeight: '800',
      fontSize: 15,
    },
    userStatusDot: {
      position: 'absolute',
      right: 0,
      bottom: 0,
      width: 8.5,
      height: 8.5,
      borderRadius: 5,
      backgroundColor: '#22C55E',
      borderWidth: 1.5,
      borderColor: colors.surface,
    },
    // Floating Textured Tooltip Box
    floatingTooltip: {
      position: 'absolute',
      left: 56,
      top: '50%',
      zIndex: 9999,
      minWidth: 180,
      maxWidth: 240,
      paddingHorizontal: 13,
      paddingVertical: 9,
      borderRadius: 13,
      borderWidth: 1,
      borderColor: colors.isDarkMode ? colors.border : 'rgba(14, 79, 59, 0.22)',
      backgroundColor: colors.isDarkMode ? 'rgba(25, 25, 25, 0.94)' : 'rgba(255, 255, 255, 0.96)',
      ...Platform.select({
        web: {
          pointerEvents: 'none',
          whiteSpace: 'nowrap',
          boxShadow: colors.isDarkMode
            ? '0 12px 28px rgba(0, 0, 0, 0.7), 0 2px 8px rgba(0, 0, 0, 0.4), inset 0 1px 0 rgba(255, 255, 255, 0.16)'
            : '0 12px 28px rgba(14, 79, 59, 0.15), 0 2px 8px rgba(0, 0, 0, 0.06), inset 0 1px 0 rgba(255, 255, 255, 0.9)',
          transition: 'opacity 0.18s cubic-bezier(0.16, 1, 0.3, 1), transform 0.18s cubic-bezier(0.16, 1, 0.3, 1)',
        } as any,
      }),
    },
    tooltipPointer: {
      position: 'absolute',
      left: -5,
      top: '50%',
      marginTop: -5,
      width: 10,
      height: 10,
      backgroundColor: colors.isDarkMode ? 'rgba(25, 25, 25, 0.94)' : 'rgba(255, 255, 255, 0.96)',
      borderLeftWidth: 1,
      borderBottomWidth: 1,
      borderColor: colors.isDarkMode ? colors.border : 'rgba(14, 79, 59, 0.22)',
      transform: [{ rotate: '45deg' }],
    },
    tooltipSheen: {
      position: 'absolute',
      top: 0,
      left: 10,
      right: 10,
      height: 1,
      backgroundColor: colors.isDarkMode ? 'rgba(255, 255, 255, 0.22)' : 'rgba(255, 255, 255, 0.85)',
      borderRadius: 1,
    },
    tooltipContent: {
      position: 'relative',
      zIndex: 2,
    },
    tooltipHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
      marginBottom: 2,
    },
    tooltipTitle: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.text,
      letterSpacing: -0.2,
    },
    tooltipActiveBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 6,
      paddingVertical: 1.5,
      borderRadius: 6,
      backgroundColor: colors.isDarkMode ? colors.surfaceLight : 'rgba(14, 79, 59, 0.12)',
    },
    tooltipActiveDot: {
      width: 5,
      height: 5,
      borderRadius: 2.5,
      backgroundColor: colors.primary,
    },
    tooltipActiveText: {
      fontSize: 12,
      fontWeight: '800',
      color: colors.primary,
      letterSpacing: 0.6,
    },
    tooltipDesc: {
      fontSize: 12,
      color: colors.textMuted,
      fontWeight: '500',
      letterSpacing: -0.1,
    },
  });
