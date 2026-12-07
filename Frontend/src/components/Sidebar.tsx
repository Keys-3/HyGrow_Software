import { BrandIcon } from './BrandIcon';
import { usePathname } from 'expo-router';
import {
  Bot,
  House,
  Settings,
  ShoppingBag,
  ShoppingCart,
  Boxes,
  ClipboardList,
  Sun,
  Moon,
  Camera,
} from 'lucide-react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Platform, Pressable, StyleSheet, Text, useWindowDimensions, View, type GestureResponderEvent } from 'react-native';
import { useEffect, useMemo, useState } from 'react';

import useAppStore from '../store/useAppStore';
import { useThemeColors } from '../theme/theme';
import { getPrimaryNavigation, isPrimaryDestinationActive, settingsHref } from '../utils/appNavigation';
import { useNavigationTransition } from './transitions/ScreenTransitionProvider';

const navIcons = { dashboard: House, ai: Bot, plants: Camera, inventory: Boxes, market: ShoppingBag, cart: ShoppingCart, orders: ClipboardList, settings: Settings };
const isWeb = Platform.OS === 'web';
const itemSize = 44;

interface FloatingTooltipProps {
  visible?: boolean;
  title: string;
  description?: string;
  styles: any;
}

function FloatingTooltip({ visible, title, description, styles }: FloatingTooltipProps) {
  if (Platform.OS !== 'web' && !visible) {
    return null;
  }

  return (
    <View
      aria-hidden
      {...(visible === undefined && { dataSet: { hygrowRailTooltip: 'true' } })}
      style={[
        styles.floatingTooltip,
        visible !== undefined && {
          opacity: visible ? 1 : 0,
          transform: [
            { translateX: visible ? 0 : -8 },
            { translateY: -25 },
          ],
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

export function Sidebar({ expanded = false }: { expanded?: boolean }) {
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

  const styles = useMemo(() => createStyles(themeColors, expanded), [themeColors, expanded]);

  if (!user) {
    return null;
  }

  const navItems = getPrimaryNavigation(user.role, farmerFeatures);
  const activeIndex = navItems.findIndex(item => isPrimaryDestinationActive(item, pathname, user.role));
  const itemGap = height <= 720 ? 2 : 6;
  const home = navItems[0];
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
      {themeColors.studioRail && <LinearGradient pointerEvents="none" colors={themeColors.studioRail}
        style={styles.railFinish} {...(isWeb && { dataSet: { hygrowRailFinish: 'true' } })} />}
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

          {expanded && <Text aria-hidden style={styles.wordmark}>HyGrow</Text>}
          {!expanded && <FloatingTooltip
            visible={hoveredKey === 'brand'}
            title="HYGROW OS"
            description="Automated Hydroponics Platform"
            styles={styles}
          />}
        </Pressable>
      </View>

      {/* Navigation labels are visible on wide screens */}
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
                  onPress={event => navigate(event, item.href, item.name, isWeb && item.key === 'cart' ? 'section' : 'sidebar')}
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
                    expanded && isActive && styles.selectedRow,
                    expanded && isTop && !isActive && styles.hoveredRow,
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
                      !expanded && isTop && styles.iconWrapTop,
                      !expanded && !isTop && isActive && styles.iconWrapActive,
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
                          ? themeColors.studioAccent
                          : themeColors.textSecondary
                      }
                      strokeWidth={isTop || isActive ? 2.4 : 1.9}
                    />
                  </View>

                  {expanded && (
                    <Text aria-hidden numberOfLines={1} style={[styles.navLabel, isActive && styles.navLabelActive]}>
                      {item.name}
                    </Text>
                  )}
                  {!expanded && <View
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
                  </View>}
                </Pressable>
            );
          })}
        </View>
      </View>

      {/* Footer Controls: Theme Toggle & User Avatar */}
      <View style={styles.footer}>
        <Pressable
          onPress={toggleTheme}
          onHoverIn={isWeb ? undefined : () => setHoveredKey('theme')}
          onHoverOut={isWeb ? undefined : () => setHoveredKey(null)}
          onFocus={isWeb ? undefined : () => setHoveredKey('theme')}
          onBlur={isWeb ? undefined : () => setHoveredKey(null)}
          accessibilityRole="button"
          accessibilityLabel={`Switch to ${isDarkMode ? 'light' : 'dark'} theme`}
          {...(isWeb && { dataSet: { hygrowRailAction: 'true', hygrowRailTheme: 'true' } })}
          style={({ pressed }) => [
            styles.themeButton,
            hoveredKey === 'theme' && styles.themeButtonHovered,
            pressed && styles.themeButtonPressed,
          ]}
        >
          <View key={isDarkMode ? 'light' : 'dark'} {...(isWeb && { dataSet: { hygrowRailThemeGlyph: 'true' } })}>
            {isDarkMode ? <Sun size={20} color={themeColors.accent} /> : <Moon size={18} color={themeColors.accent} />}
          </View>

          <FloatingTooltip
            visible={isWeb ? undefined : hoveredKey === 'theme'}
            title={isDarkMode ? 'Light Mode' : 'Dark Mode'}
            description={`Switch to ${isDarkMode ? 'light daylight' : 'dark night'} theme`}
            styles={styles}
          />
        </Pressable>

        <Pressable
          accessibilityRole={isWeb ? 'link' : 'button'}
          accessibilityLabel="Open Settings"
          onPress={event => navigate(event, settingsHref, 'Settings')}
          onHoverIn={() => setHoveredKey('user')}
          onHoverOut={() => setHoveredKey(null)}
          onFocus={() => setHoveredKey('user')}
          onBlur={() => setHoveredKey(null)}
          style={styles.userCard}
          {...(isWeb && { href: settingsHref, dataSet: { hygrowRailAction: 'true' } })}
        >
          <View style={styles.avatarWrap}>
            <Text style={styles.avatarText}>{userInitial}</Text>
            <View style={styles.userStatusDot} />
          </View>

          {expanded && (
            <View style={styles.profileCopy} aria-hidden>
              <Text numberOfLines={1} style={styles.profileName}>{user.name || user.email || 'Account'}</Text>
              <Text style={styles.profileLabel}>Profile & settings</Text>
            </View>
          )}
          {!expanded && <FloatingTooltip
            visible={hoveredKey === 'user'}
            title={user.name || 'User Profile'}
            description="Open Settings"
            styles={styles}
          />}
        </Pressable>
      </View>
    </View>
  );
}

const createStyles = (colors: any, expanded: boolean) =>
  StyleSheet.create({
    floatingContainer: {
      position: Platform.OS === 'web' ? 'fixed' : 'absolute',
      left: 10,
      top: 12,
      bottom: 12,
      width: expanded ? 202 : 66,
      borderRadius: colors.isDarkMode ? 16 : 24,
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
            ? '0 8px 28px rgba(0, 0, 0, 0.28)'
            : '0 8px 28px rgba(0, 0, 0, 0.06)',
        } as any,
        default: {
          elevation: 12,
        },
      }),
    },
    railFinish: { ...StyleSheet.absoluteFill, borderRadius: colors.isDarkMode ? 16 : 24 },
    wordmark: { fontSize: 24, fontWeight: '800', letterSpacing: -0.8, color: colors.text },
    header: {
      width: '100%',
      alignItems: 'center',
      paddingTop: 12,
      paddingBottom: 12,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
      position: 'relative',
      overflow: 'visible',
    },
    logoBtn: {
      width: expanded ? '86%' : itemSize,
      flexDirection: 'row',
      gap: 10,
      height: itemSize,
      alignItems: 'center',
      justifyContent: expanded ? 'flex-start' : 'center',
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
      paddingVertical: 12,
      alignItems: 'center',
      justifyContent: expanded ? 'flex-start' : 'center',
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
      width: expanded ? '88%' : itemSize,
      height: itemSize,
      borderRadius: colors.isDarkMode ? 8 : 12,
      flexDirection: 'row',
      justifyContent: expanded ? 'flex-start' : 'center',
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
    selectedRow: { backgroundColor: colors.isDarkMode ? colors.activeTint : '#FFFFFF' },
    hoveredRow: { backgroundColor: colors.isDarkMode ? colors.surfaceMuted : colors.activeTint },
    iconWrap: {
      width: itemSize,
      height: itemSize,
      borderRadius: 11,
      position: expanded ? 'relative' : 'absolute',
      justifyContent: 'center',
      alignItems: 'center',
      backgroundColor: 'transparent',
    },
    iconWrapTop: {
      backgroundColor: colors.activeTint,
      ...Platform.select({
        web: { boxShadow: 'none' } as any,
        default: { elevation: 8 },
      }),
    },
    iconWrapActive: {
      backgroundColor: colors.activeTint,
    },
    navLabel: {
      color: colors.textSecondary,
      flex: 1,
      paddingLeft: 6,
      paddingRight: 8,
      fontSize: 13,
      fontWeight: '600',
    },
    navLabelActive: { color: colors.studioAccent, fontWeight: '700' },
    magnifyLabel: {
      position: 'absolute',
      top: 3,
      height: 38,
      paddingHorizontal: 18,
      borderRadius: 99,
      backgroundColor: colors.surfaceLight,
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
      backgroundColor: colors.surfaceLight,
      transform: [{ rotate: '45deg' }],
    },
    magnifyLabelText: {
      color: colors.text,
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
    profileCopy: { flex: 1, minWidth: 0, gap: 2 },
    profileName: { color: colors.text, fontSize: 13, fontWeight: '700' },
    profileLabel: { color: colors.textSecondary, fontSize: 11 },
    userCard: {
      width: expanded ? '86%' : itemSize,
      height: itemSize,
      flexDirection: 'row',
      gap: 8,
      justifyContent: expanded ? 'flex-start' : 'center',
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
      backgroundColor: colors.studioAction,
      justifyContent: 'center',
      alignItems: 'center',
      position: 'relative',
    },
    avatarText: {
      color: colors.studioActionText,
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
      pointerEvents: 'none',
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
    tooltipDesc: {
      fontSize: 12,
      color: colors.textMuted,
      fontWeight: '500',
      letterSpacing: -0.1,
    },
  });
