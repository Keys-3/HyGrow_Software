import { useThemeSwitch } from './transitions/ThemeTransition';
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
  Users,
} from 'lucide-react-native';
import { Platform, Pressable, StyleSheet, Text, useWindowDimensions, View, type GestureResponderEvent, type PointerEvent } from 'react-native';
import { useEffect, useMemo, useRef, useState } from 'react';

import useAppStore from '../store/useAppStore';
import { useThemeColors } from '../theme/theme';
import { getDesktopSidebarMetrics, getPrimaryNavigation, isPrimaryDestinationActive, settingsHref } from '../utils/appNavigation';
import { useNavigationTransition } from './transitions/ScreenTransitionProvider';

const navIcons = { management: Users, dashboard: House, ai: Bot, plants: Camera, inventory: Boxes, market: ShoppingBag, cart: ShoppingCart, orders: ClipboardList, settings: Settings };
const isWeb = Platform.OS === 'web';

// The hit areas stay fixed. Only their circular faces follow the pointer.
function resetMagnification(group: HTMLElement | null) {
  group?.querySelectorAll<HTMLElement>('[data-hygrow-rail-item]').forEach(link => {
    link.style.removeProperty('--hg-zoom');
    delete link.dataset.hgNear;
  });
}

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

export function Sidebar() {
  const pathname = usePathname();
  const navigateWithTransition = useNavigationTransition();
  const { width, height } = useWindowDimensions();
  const { railWidth, itemSize, inset } = getDesktopSidebarMetrics(width);
  const user = useAppStore((state) => state.user);
  const farmerFeatures = useAppStore((state) => state.farmerFeatures);
  const navItems = user ? getPrimaryNavigation(user.role, farmerFeatures) : [];
  const tightHeight = height < (user?.role === 'admin' ? 720 : 640);
  const tapSize = tightHeight ? 44 : itemSize;
  const slot = isWeb ? Math.max(44, Math.min(tapSize + 20,
    Math.floor((height - 3 * tapSize - (tightHeight ? 76 : 108)) / Math.max(1, navItems.length)))) : tapSize;
  const face = isWeb ? Math.min(44, Math.floor(slot / 1.53)) : tapSize;
  const iconSize = isWeb ? Math.max(18, Math.round(face / 2)) : Math.round(tapSize * 0.46);
  const pointerGroup = useRef<HTMLElement | null>(null);
  const isDarkMode = useAppStore((state) => state.isDarkMode);
  const toggleTheme = useThemeSwitch();
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [keyboardFocusLabel, setKeyboardFocusLabel] = useState<string | null>(null);
  const [touchFocusLabel, setTouchFocusLabel] = useState<string | null>(null);
  const themeColors = useThemeColors(pathname === '/dashboard' ? 'dashboard' : undefined);

  useEffect(() => {
    const clearLabels = () => {
      resetMagnification(pointerGroup.current);
      pointerGroup.current = null;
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
  }, [pathname, slot, user?.role]);

  const styles = useMemo(() => createStyles(themeColors, railWidth, tapSize, tightHeight, inset), [themeColors, railWidth, tapSize, tightHeight, inset]);

  if (!user) {
    return null;
  }

  const activeIndex = navItems.findIndex(item => isPrimaryDestinationActive(item, pathname, user.role));
  const itemGap = isWeb ? 0 : tightHeight ? 4 : 8;
  const home = navItems[0];
  const userInitial = (user.name || user.email || 'H').charAt(0).toUpperCase();
  const magnifierLabel = touchFocusLabel ?? hoveredKey ?? keyboardFocusLabel;
  const magnifierIndex = navItems.findIndex(item => item.name === magnifierLabel);

  const followPointer = (event: PointerEvent) => {
    if (event.nativeEvent.pointerType === 'touch') return;
    const group = event.currentTarget as unknown as HTMLElement;
    pointerGroup.current = group;
    const y = event.nativeEvent.clientY - group.getBoundingClientRect().top;
    // Only moving to a different link needs a React update.
    group.querySelectorAll<HTMLElement>('[data-hygrow-rail-item]').forEach((link, index) => {
      const distance = (y - (index + 0.5) * slot) / (slot * 0.81);
      const scale = 1 + 0.75 * Math.exp(-distance * distance);
      link.style.setProperty('--hg-zoom', scale.toFixed(3));
      if (scale > 1.12) link.dataset.hgNear = 'true';
      else delete link.dataset.hgNear;
    });
  };

  const navigate = (event: GestureResponderEvent, href: string, name: string, mode: 'sidebar' | 'section' = 'sidebar') => {
    if (isWeb && event) {
      const { altKey, button, ctrlKey, metaKey, shiftKey } = event as unknown as MouseEvent;
      if (altKey || ctrlKey || metaKey || shiftKey || (button != null && button !== 0)) return;
      event.preventDefault();
    }
    navigateWithTransition(href, name, mode);
  };

  return (
    <View style={styles.floatingContainer} {...(isWeb && { dataSet: { hygrowRail: 'true',
      hgScroll: height < 44 * (navItems.length + 3) + 62 ? 'true' : undefined } })}>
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
            title="HyGrow"
            description="Open your home page"
            styles={styles}
          />
        </Pressable>
      </View>

      {/* Each icon reveals its own label on hover or focus. */}
      <View style={styles.navContainer}>
        <View
          style={[styles.navGroup, { gap: itemGap }]}
          role={isWeb ? 'navigation' : undefined}
          accessibilityLabel="Primary navigation"
          testID="desktop-primary-navigation"
          {...(isWeb && {
            onPointerMove: followPointer,
            onPointerLeave: () => {
              resetMagnification(pointerGroup.current);
              pointerGroup.current = null;
              setHoveredKey(null);
            },
          })}
        >
          {navItems.map((item, index) => {
            const Icon = navIcons[item.key];
            const isActive = index === activeIndex;
            const distance = magnifierIndex < 0 ? Infinity : Math.abs(index - magnifierIndex);
            const isTop = distance === 0;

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
                      resetMagnification(pointerGroup.current);
                      setHoveredKey(null);
                      setKeyboardFocusLabel(item.name);
                    }
                  }}
                  onBlur={() => setKeyboardFocusLabel((current) => current === item.name ? null : current)}
                  onPressIn={() => setTouchFocusLabel(item.name)}
                  onPressOut={() => setTouchFocusLabel(null)}
                  style={StyleSheet.flatten([
                    styles.navItem,
                    { height: slot, zIndex: isTop ? 30 : 1 },
                  ])}
                  {...(isWeb && {
                    dataSet: { hygrowRailItem: 'true', hgHighlighted: isTop ? 'true' : undefined,
                      hgDistance: distance <= 2 ? String(distance) : undefined },
                    href: item.href,
                  })}
                >
                  <View
                    style={[
                      styles.iconWrap,
                      { width: face, height: face, borderRadius: face / 2 },
                      !isWeb && isTop && styles.iconWrapTop,
                      !isWeb && !isTop && isActive && styles.iconWrapActive,
                    ]}
                    {...(isWeb && { dataSet: { hygrowRailIcon: 'true' } })}
                  >
                    <Icon
                      size={iconSize}
                      width={iconSize}
                      height={iconSize}
                      color={
                        isWeb ? 'currentColor' : isTop || isActive
                          ? themeColors.studioAccent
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
                        top: (slot - 38) / 2,
                        left: isWeb ? (tapSize - face) / 2 + face + 14 : (railWidth + tapSize) / 2 + 10,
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
            description={`Switch to ${isDarkMode ? 'light' : 'dark'} theme`}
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

          <FloatingTooltip
            visible={hoveredKey === 'user'}
            title={user.name || 'User Profile'}
            description="Open Settings"
            styles={styles}
          />
        </Pressable>
      </View>
    </View>
  );
}

const createStyles = (colors: any, railWidth: number, itemSize: number, tightHeight: boolean, inset: number) =>
  StyleSheet.create({
    floatingContainer: {
      position: Platform.OS === 'web' ? 'fixed' : 'absolute',
      left: inset,
      top: isWeb ? '50%' : 12,
      bottom: isWeb ? undefined : 12,
      width: railWidth,
      borderRadius: railWidth / 2,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      zIndex: 100,
      overflow: 'visible',
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    header: {
      width: '100%',
      alignItems: 'center',
      paddingTop: tightHeight ? 8 : 14,
      paddingBottom: tightHeight ? 4 : 12,
      position: 'relative',
      overflow: 'visible',
    },
    logoBtn: {
      width: itemSize,
      flexDirection: 'row',
      gap: 8,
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
      flex: isWeb ? undefined : 1,
      width: '100%',
      paddingVertical: tightHeight ? 4 : 12,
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
      borderRadius: itemSize / 2,
      flexDirection: 'row',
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
      borderRadius: 11,
      position: 'absolute',
      justifyContent: 'center',
      alignItems: 'center',
      backgroundColor: isWeb ? undefined : 'transparent',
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
    magnifyLabel: {
      position: 'absolute',
      top: (itemSize - 38) / 2,
      height: 38,
      paddingHorizontal: 14,
      borderRadius: 12,
      backgroundColor: colors.isDarkMode ? '#353535' : '#10241B',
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
      backgroundColor: colors.isDarkMode ? '#353535' : '#10241B',
      transform: [{ rotate: '45deg' }],
    },
    magnifyLabelText: {
      color: '#FFFFFF',
      fontSize: 15,
      lineHeight: 18,
      fontWeight: '700',
      fontFamily: Platform.OS === 'web' ? 'Manrope' : undefined,
      zIndex: 1,
      ...Platform.select({ web: { whiteSpace: 'nowrap' } as any }),
    },
    footer: {
      width: '100%',
      paddingVertical: 8,
      alignItems: 'center',
      gap: 8,
      position: 'relative',
      overflow: 'visible',
    },
    themeButton: {
      width: itemSize,
      height: itemSize,
      borderRadius: itemSize / 2,
      backgroundColor: colors.surfaceLight,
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
      flexDirection: 'row',
      gap: 8,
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
      backgroundColor: colors.studioAction,
      justifyContent: 'center',
      alignItems: 'center',
      position: 'relative',
    },
    avatarText: {
      color: colors.studioActionText,
      fontWeight: '800',
      fontSize: 16,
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
      backgroundColor: colors.surface,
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
      backgroundColor: colors.surface,
      borderLeftWidth: 1,
      borderBottomWidth: 1,
      borderColor: colors.isDarkMode ? colors.border : 'rgba(14, 79, 59, 0.22)',
      transform: [{ rotate: '45deg' }],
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
