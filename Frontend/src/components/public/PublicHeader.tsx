import { useMemo } from 'react';
import { Link } from 'expo-router';
import { View, Text, StyleSheet, Platform, useWindowDimensions, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ShoppingBag, ArrowRight, Sun, Moon } from 'lucide-react-native';
import { BrandIcon } from '../BrandIcon';
import { PressableScale } from '../PressableScale';
import { useThemeColors } from '../../theme/theme';
import useAppStore from '../../store/useAppStore';
import { usePublicAccountDestination, usePublicPageNavigation } from './PublicPageNavigation';

interface PublicHeaderProps {
  activeRoute?: 'home' | 'products' | 'blogs' | 'faq' | 'contact';
}

const currentPage = (selected: boolean) => Platform.OS === 'web'
  ? { 'aria-current': selected ? 'page' : undefined }
  : { accessibilityState: { selected } };

export function PublicHeader({ activeRoute = 'home' }: PublicHeaderProps) {
  const { warm, link, routeName, focused } = usePublicPageNavigation();
  const account = usePublicAccountDestination();
  const themeColors = useThemeColors();
  const { top } = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const isMobile = width < 960;
  const isSmallMobile = width < 480;
  const styles = useMemo(() => createStyles(themeColors, isMobile, isSmallMobile), [themeColors, isMobile, isSmallMobile]);
  const { isDarkMode } = themeColors;
  const toggleTheme = useAppStore((state) => state.toggleTheme);
  const showMarketplaceLink = account.role !== 'customer';

  const navLinks = [
    { key: 'home', label: 'Home', path: '/' },
    { key: 'products', label: 'Technology', path: '/products' },
    { key: 'blogs', label: 'Research', path: '/blogs' },
    { key: 'faq', label: 'FAQ', path: '/faq' },
    { key: 'contact', label: 'Contact', path: '/contact' },
  ] as const;

  return (
    <View role="banner" testID={`public-header-${routeName}`}
      {...(Platform.OS === 'web' && { dataSet: { publicPageFocused: String(focused) } })}
      style={[styles.headerContainer, Platform.OS !== 'web' && { paddingTop: top + (isMobile ? 12 : 16) }]}>
      <View style={styles.mainRow}>
        {/* Brand / Logo */}
        <Link {...link('/')}>
          <PressableScale
            style={styles.brandRow}
            onHoverIn={() => warm('/')}
            onFocus={() => warm('/')}
            accessibilityLabel="HyGrow home"
            activeScale={0.97}
          >
            <BrandIcon size={32} />
            <Text style={styles.brandTitle}>HYGROW</Text>
          </PressableScale>
        </Link>

        {/* Desktop Navigation Links */}
        {!isMobile && (
          <View role="navigation" accessibilityLabel="Main navigation" style={styles.desktopNav}>
            {navLinks.map((item) => {
              const isActive = activeRoute === item.key;
              return (
                <Link key={item.key} {...link(item.path)}>
                  <PressableScale
                    onHoverIn={() => warm(item.path)}
                    onFocus={() => warm(item.path)}
                    {...currentPage(isActive)}
                    style={StyleSheet.flatten([styles.navItem, isActive && styles.navItemActive])}
                    activeScale={0.96}
                  >
                    <Text style={[styles.navItemText, isActive && styles.navItemTextActive]}>{item.label}</Text>
                  </PressableScale>
                </Link>
              );
            })}
          </View>
        )}

        {/* Action Buttons */}
        <View style={styles.navActions}>
          <PressableScale
            onPress={toggleTheme}
            style={styles.themeToggle}
            accessibilityRole="button"
            accessibilityLabel={`Switch to ${isDarkMode ? 'light' : 'dark'} theme`}
            activeScale={0.92}
          >
            {isDarkMode ? (
              <Sun size={16} color={themeColors.textSecondary} />
            ) : (
              <Moon size={16} color={themeColors.textSecondary} />
            )}
          </PressableScale>

          {!isMobile && showMarketplaceLink && (
            <Link {...link('/market')}>
              <PressableScale style={styles.navLinkMarket} activeScale={0.96}>
                <ShoppingBag size={14} color={themeColors.textSecondary} />
                <Text style={styles.navLinkMarketText}>Marketplace</Text>
              </PressableScale>
            </Link>
          )}

          <Link {...link(account.href)}>
            <PressableScale style={styles.navSignInBtn} activeScale={0.96}>
              <Text style={styles.navSignInText}>{account.label}</Text>
              <ArrowRight size={13} color={themeColors.actionText} />
            </PressableScale>
          </Link>
        </View>
      </View>

      {isMobile && (
        <View style={styles.mobileNavWrapper}>
          <View role="navigation" accessibilityLabel="Main navigation" style={styles.mobileNavContent}>
            {navLinks.map((item) => {
              const isActive = activeRoute === item.key;
              return (
                <Link key={item.key} {...link(item.path)}>
                  <PressableScale
                    onHoverIn={() => warm(item.path)}
                    onFocus={() => warm(item.path)}
                    {...currentPage(isActive)}
                    style={StyleSheet.flatten([styles.mobilePill, isActive && styles.mobilePillActive])}
                    activeScale={0.95}
                  >
                    <Text style={[styles.mobilePillText, isActive && styles.mobilePillTextActive]}>{item.label}</Text>
                  </PressableScale>
                </Link>
              );
            })}
            {showMarketplaceLink && <Link {...link('/market')}>
              <PressableScale style={styles.mobilePill} activeScale={0.95}>
                <Text style={styles.mobilePillText}>Marketplace</Text>
              </PressableScale>
            </Link>}
          </View>
        </View>
      )}
    </View>
  );
}

const createStyles = (themeColors: any, isMobile: boolean, isSmallMobile: boolean) =>
  StyleSheet.create({
    headerContainer: {
      backgroundColor: themeColors.surfaceGlass,
      borderBottomWidth: 1,
      borderBottomColor: themeColors.border,
      paddingBottom: isMobile ? 10 : 12,
      paddingHorizontal: isSmallMobile ? 12 : isMobile ? 16 : 24,
      ...Platform.select({
        web: {
          paddingTop: `calc(${isMobile ? 12 : 16}px + env(safe-area-inset-top, 0px))`,
          position: 'sticky',
          top: 0,
          zIndex: 50,
          backdropFilter: 'blur(16px)',
        } as unknown as ViewStyle,
      }),
    },
    mainRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      maxWidth: 1320,
      marginHorizontal: 'auto',
      width: '100%',
    },
    brandRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    brandTitle: {
      fontSize: isSmallMobile ? 16 : 18,
      fontWeight: '900',
      color: themeColors.adapt('#F8FAF8', themeColors.text),
      letterSpacing: 1.5,
    },
    desktopNav: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    navItem: {
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: 8,
    },
    navItemActive: {
      backgroundColor: themeColors.adapt('rgba(255, 255, 255, 0.15)', themeColors.primaryGlow),
      borderWidth: 1,
      borderColor: themeColors.adapt('rgba(52, 211, 153, 0.3)', themeColors.border),
    },
    navItemText: {
      fontSize: 14,
      fontWeight: '600',
      color: themeColors.adapt('#9CB0A2', themeColors.textSecondary),
      letterSpacing: 0.2,
    },
    navItemTextActive: {
      color: themeColors.adapt('#34D399', themeColors.primaryLight),
      fontWeight: '700',
    },
    navActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: isSmallMobile ? 6 : 10,
    },
    themeToggle: {
      width: 34,
      height: 34,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 9,
      borderWidth: 1,
      borderColor: themeColors.border,
      backgroundColor: themeColors.surfaceLight,
    },
    navLinkMarket: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: themeColors.adapt('rgba(255, 255, 255, 0.08)', themeColors.border),
      backgroundColor: themeColors.adapt('rgba(255, 255, 255, 0.03)', themeColors.surfaceLight),
    },
    navLinkMarketText: {
      fontSize: 13,
      fontWeight: '600',
      color: themeColors.adapt('#9CB0A2', themeColors.textSecondary),
    },
    navSignInBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      backgroundColor: themeColors.action,
      paddingHorizontal: isSmallMobile ? 10 : 14,
      paddingVertical: 8,
      borderRadius: 8,
    },
    navSignInText: {
      fontSize: isSmallMobile ? 11 : 12,
      fontWeight: '700',
      color: themeColors.adapt('#0B130E', themeColors.actionText),
      letterSpacing: 0.2,
    },
    mobileNavWrapper: {
      marginTop: 8,
      paddingBottom: 2,
    },
    mobileNavContent: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'center',
      gap: 8,
      paddingVertical: 2,
      paddingHorizontal: isSmallMobile ? 4 : 8,
    },
    mobilePill: {
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 9999,
      backgroundColor: themeColors.adapt('rgba(255, 255, 255, 0.05)', themeColors.surfaceLight),
      borderWidth: 1,
      borderColor: themeColors.adapt('rgba(255, 255, 255, 0.08)', themeColors.border),
    },
    mobilePillActive: {
      backgroundColor: themeColors.adapt('rgba(255, 255, 255, 0.2)', themeColors.primaryGlow),
      borderColor: themeColors.adapt('#34D399', themeColors.borderActive),
    },
    mobilePillText: {
      fontSize: 13,
      color: themeColors.adapt('#9CB0A2', themeColors.textSecondary),
      fontWeight: '600',
    },
    mobilePillTextActive: {
      color: themeColors.adapt('#34D399', themeColors.primaryLight),
      fontWeight: '700',
    },
  });
