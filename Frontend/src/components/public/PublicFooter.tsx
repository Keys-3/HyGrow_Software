import { useMemo } from 'react';
import { Link, type Href } from 'expo-router';
import { View, Text, StyleSheet, useWindowDimensions } from 'react-native';
import { ShieldCheck, HeartHandshake, Zap, ArrowRight } from 'lucide-react-native';
import { BrandIcon } from '../BrandIcon';
import { PressableScale } from '../PressableScale';
import { useThemeColors } from '../../theme/theme';
import { usePublicAccountDestination, usePublicPageNavigation } from './PublicPageNavigation';

export function PublicFooter() {
  const { link, warm } = usePublicPageNavigation();
  const account = usePublicAccountDestination();
  const themeColors = useThemeColors();
  const { width } = useWindowDimensions();
  const isMobile = width < 768;
  const isSmallMobile = width < 480;
  const styles = useMemo(() => createStyles(themeColors, isMobile, isSmallMobile), [themeColors, isMobile, isSmallMobile]);
  const currentYear = new Date().getFullYear();
  const footerLink = (href: Extract<Href, string>, label: string) => (
    <Link {...link(href)}>
      <PressableScale onHoverIn={() => warm(href)} onFocus={() => warm(href)} style={styles.columnLink}>
        <Text style={styles.columnLinkText}>{label}</Text>
      </PressableScale>
    </Link>
  );

  return (
    <View role="contentinfo" style={styles.footer}>
      <View style={styles.footerContainer}>
        {/* Top Brand & Mission Banner */}
        <View style={styles.topRow}>
          <View style={styles.brandBlock}>
            <View style={styles.brandRow}>
              <BrandIcon size={32} />
              <Text style={styles.brandTitle}>HYGROW</Text>
            </View>
            <Text style={styles.tagline}>
              Monitor hydroponic growing conditions, keep plant logs, and find produce from local growers.
            </Text>
          </View>

          {/* Quick CTA Card */}
          <View style={styles.ctaMiniCard}>
            <View style={styles.ctaButtonsRow}>
              <Link {...link('/market')}>
                <PressableScale style={styles.ctaBtnPrimary} activeScale={0.96}>
                  <Text style={styles.ctaBtnPrimaryText}>Marketplace</Text>
                  <ArrowRight size={13} color={themeColors.actionText} />
                </PressableScale>
              </Link>
              {account.role !== 'customer' && <Link {...link(account.href)}>
                <PressableScale style={styles.ctaBtnSecondary} activeScale={0.96}>
                  <Text style={styles.ctaBtnSecondaryText}>{account.label}</Text>
                </PressableScale>
              </Link>}
            </View>
          </View>
        </View>

        <View style={styles.divider} />

        {/* Footer Navigation Columns Matrix */}
        <View role="navigation" accessibilityLabel="Footer navigation" style={styles.columnsGrid}>
          <View style={styles.column}>
            <Text style={styles.columnHeading}>PROJECT</Text>
            {footerLink('/products', 'Technology')}
            {footerLink('/blogs', 'Research')}
          </View>

          <View style={styles.column}>
            <Text style={styles.columnHeading}>SUPPORT</Text>
            {footerLink('/faq', 'FAQ')}
            {footerLink('/contact', 'Contact')}
          </View>

          {account.role && <View style={styles.column}>
            <Text style={styles.columnHeading}>YOUR ACCOUNT</Text>
            {footerLink('/orders', 'Orders')}
            {account.role !== 'customer' && <>
              {footerLink('/inventory', 'Inventory')}
              {footerLink('/analytics', 'Sensor analytics')}
              {footerLink('/ai', 'AI Tools')}
            </>}
          </View>}

          {/* Column 4: Trust & Assurance */}
          <View style={styles.column}>
            <Text style={styles.columnHeading}>VERIFICATION</Text>
            <View style={styles.trustBadgeWrap}>
              <ShieldCheck size={14} color={themeColors.accent} />
              <Text style={styles.trustBadgeText}>Zero Pesticide Verified</Text>
            </View>
            <View style={styles.trustBadgeWrap}>
              <Zap size={14} color={themeColors.accent} />
              <Text style={styles.trustBadgeText}>100% Water Recirculation</Text>
            </View>
            <View style={styles.trustBadgeWrap}>
              <HeartHandshake size={14} color={themeColors.accent} />
              <Text style={styles.trustBadgeText}>Direct Farmer Remittance</Text>
            </View>
          </View>
        </View>

        <View style={styles.divider} />

        {/* Bottom Legal & Copyright Bar */}
        <View style={styles.bottomRow}>
          <Text style={styles.copyrightText}>
            © {currentYear} HYGROW Systems Inc. All rights reserved.
          </Text>
        </View>
      </View>
    </View>
  );
}

const createStyles = (themeColors: any, isMobile: boolean, isSmallMobile: boolean) =>
  StyleSheet.create({
    footer: {
      backgroundColor: themeColors.adapt('#151719', themeColors.surfaceMuted),
      borderTopWidth: 1,
      borderTopColor: themeColors.adapt('rgba(52, 211, 153, 0.18)', themeColors.border),
      paddingTop: isMobile ? 36 : 48,
      paddingBottom: isMobile ? 76 : 48,
      paddingHorizontal: isSmallMobile ? 16 : isMobile ? 20 : 24,
    },
    footerContainer: {
      maxWidth: 1320,
      marginHorizontal: 'auto',
      width: '100%',
    },
    topRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
      gap: isMobile ? 20 : 32,
      marginBottom: isMobile ? 24 : 36,
    },
    brandBlock: {
      flex: 1,
      minWidth: isMobile ? '100%' : 280,
      maxWidth: isMobile ? '100%' : 520,
    },
    brandRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      marginBottom: 12,
    },
    brandTitle: {
      fontSize: 20,
      fontWeight: '900',
      color: themeColors.adapt('#F8FAF8', themeColors.text),
      letterSpacing: 2,
    },
    tagline: {
      fontSize: 14,
      color: themeColors.adapt('#9CB0A2', themeColors.textSecondary),
      lineHeight: 20,
      marginBottom: 16,
    },
    ctaMiniCard: {
      backgroundColor: themeColors.adapt('#1C1C1C', themeColors.surface),
      borderWidth: 1,
      borderColor: themeColors.adapt('rgba(52, 211, 153, 0.2)', themeColors.border),
      borderRadius: 16,
      padding: isSmallMobile ? 16 : 20,
      minWidth: isMobile ? '100%' : 280,
      maxWidth: isMobile ? '100%' : 420,
      flex: 1,
    },
    ctaButtonsRow: {
      flexDirection: 'row',
      alignItems: 'stretch',
      gap: 10,
    },
    ctaBtnPrimary: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      flex: isSmallMobile ? 1 : undefined,
      gap: 6,
      backgroundColor: themeColors.action,
      paddingHorizontal: 14,
      paddingVertical: 9,
      borderRadius: 8,
      minHeight: 44,
    },
    ctaBtnPrimaryText: {
      fontSize: 13,
      fontWeight: '700',
      color: themeColors.adapt('#0B130E', themeColors.actionText),
      flexShrink: 1,
      textAlign: 'center',
    },
    ctaBtnSecondary: {
      alignItems: 'center',
      justifyContent: 'center',
      flex: isSmallMobile ? 1 : undefined,
      paddingHorizontal: 14,
      paddingVertical: 9,
      borderRadius: 8,
      borderWidth: 1,
      minHeight: 44,
      borderColor: 'rgba(255, 255, 255, 0.12)',
      backgroundColor: 'rgba(255, 255, 255, 0.04)',
    },
    ctaBtnSecondaryText: {
      fontSize: 13,
      fontWeight: '600',
      color: themeColors.textSecondary,
      textAlign: 'center',
    },
    divider: {
      height: 1,
      backgroundColor: 'rgba(52, 211, 153, 0.12)',
      marginVertical: isMobile ? 20 : 28,
    },
    columnsGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'space-between',
      gap: isMobile ? 20 : 24,
    },
    column: {
      width: isSmallMobile ? '100%' : isMobile ? '47%' : 'auto',
      minWidth: isSmallMobile ? '100%' : isMobile ? 140 : 160,
      flex: isMobile ? undefined : 1,
      flexGrow: isMobile ? 0 : 1,
      flexShrink: 0,
      flexBasis: isMobile ? 'auto' : 0,
    },
    columnHeading: {
      fontSize: 12,
      fontWeight: '800',
      color: themeColors.adapt('#34D399', themeColors.primaryLight),
      letterSpacing: 1,
      marginBottom: 12,
    },
    columnLink: {
      paddingVertical: 5,
    },
    columnLinkText: {
      fontSize: 14,
      color: themeColors.adapt('#9CB0A2', themeColors.textSecondary),
      fontWeight: '500',
    },
    trustBadgeWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginVertical: 4,
    },
    trustBadgeText: {
      fontSize: 12,
      color: themeColors.primaryLight,
      fontWeight: '600',
    },
    bottomRow: {
      flexDirection: isSmallMobile ? 'column' : 'row',
      flexWrap: 'wrap',
      justifyContent: 'space-between',
      alignItems: isSmallMobile ? 'flex-start' : 'center',
      gap: 12,
      paddingTop: 8,
    },
    copyrightText: {
      fontSize: 13,
      color: themeColors.adapt('#6B7E72', themeColors.textMuted),
    },
  });
