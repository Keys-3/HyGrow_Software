import { publicPages } from '../src/utils/publicSeo.mjs';
import SafeImage from '../src/components/SafeImage';
import React, { useMemo } from 'react';
import { View, Text, StyleSheet, ScrollView, Platform, useWindowDimensions } from 'react-native';
import { Stack } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import {
  Cpu,
  Droplets,
  Layers,
  FlaskConical,
  Bot,
  Zap,
  CheckCircle2,
  ArrowRight,
  ShieldCheck,
  Radio,
  Sliders,
  Sparkles,
} from 'lucide-react-native';
import { PublicHeader } from '../src/components/public/PublicHeader';
import { PublicFooter } from '../src/components/public/PublicFooter';
import { PressableScale } from '../src/components/PressableScale';
import { useThemeColors, buttonLabelAlignment } from '../src/theme/theme';
import { useNavigationTransition } from '../src/components/transitions/ScreenTransitionProvider';

export default function ProductsScreen() {
  const navigateWithTransition = useNavigationTransition();
  const { width: viewportWidth } = useWindowDimensions();
  const themeColors = useThemeColors();
  const styles = useMemo(() => createStyles(themeColors, viewportWidth), [themeColors, viewportWidth]);
  const products = [
    {
      id: 'controller-s3',
      name: 'HyGrow S3 Controller',
      tagline: 'Hydroponic monitoring station',
      image: 'https://images.unsplash.com/photo-1518770660439-4636190af475?w=800&q=80',
      badge: 'HARDWARE',
      desc: 'Read connected water and air sensors from an ESP32-S3 controller. Use Device Doctor for local readings, calibration, and diagnostics.',
      specs: ['2.4 GHz Wi-Fi', 'pH, TDS, temperature, and humidity when sensors are connected', 'Local monitoring and HyGrow Cloud uploads'],
    },
    {
      id: 'grower',
      name: 'HyGrow Grower App',
      tagline: 'Crop records and inventory',
      image: 'https://images.unsplash.com/photo-1585320806297-9794b3e4eeae?w=800&q=80',
      badge: 'APP',
      desc: 'See sensor readings, track plant logs, and manage produce inventory in a HyGrow account.',
      specs: ['Plant logs with photos', 'Sensor charts and daily summaries', 'Produce listings and orders'],
    },
    {
      id: 'vision-ai',
      name: 'Plant Health and Yield Tools',
      tagline: 'Leaf photo analysis and yield estimates',
      image: 'https://images.unsplash.com/photo-1466692476868-aef1dfb1e735?w=800&q=80',
      badge: 'AI TOOLS',
      desc: 'Submit a leaf photo for suggestions to investigate, or enter crop conditions for a yield estimate.',
      specs: ['Leaf photo checks', 'Yield estimates from crop inputs'],
    },
  ];

  const useCases = [
    { title: 'Home growers', detail: 'Check a station’s sensor readings and keep a record of each crop.' },
    { title: 'Farm teams', detail: 'Follow growing conditions and manage produce listings from a grower account.' },
    { title: 'Research and education', detail: 'Review readings and export plant logs for your records.' },
  ];

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ headerShown: false, title: publicPages['/products'].title }} />
      <PublicHeader activeRoute="products" />

      <ScrollView testID="public-page-content" showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        {/* Hero Section */}
        <View style={styles.heroSection}>
          <LinearGradient
            colors={themeColors.isDarkMode
              ? themeColors.globalBackground
              : [themeColors.secondary, themeColors.secondaryLight]}
            style={styles.heroGradient} {...(Platform.OS === 'web' && { dataSet: { hygrowPanel: 'true' } })}
          >
            <View style={styles.heroBadge}>
              <Sparkles size={12} color={themeColors.accent} />
              <Text style={styles.heroBadgeText}>HYGROW TECHNOLOGY</Text>
            </View>
            <Text style={styles.heroTitle} accessibilityRole="header" aria-level={1}>
              Tools for <Text style={styles.heroTitleAccent}>hydroponic growers</Text>
            </Text>
            <Text style={styles.heroSub}>
              Explore the HyGrow controller, grower app, and plant health tools.
            </Text>
          </LinearGradient>
        </View>

        {/* Product Showcase Cards */}
        <View style={styles.productsGrid}>
          {products.map((p, idx) => (
            <View key={p.id} style={styles.productCard} {...(Platform.OS === 'web' && { dataSet: { hygrowPanel: 'true' } })}>
              <View style={styles.imageWrap}>
                <SafeImage source={{ uri: p.image }} style={styles.productImage} resizeMode="cover" />
                <LinearGradient
                  colors={['transparent', themeColors.overlay]}
                  style={styles.imageOverlay}
                />
                <View style={styles.productBadgeWrap}>
                  <Text style={styles.productBadgeText}>{p.badge}</Text>
                </View>
              </View>

              <LinearGradient
                colors={themeColors.isDarkMode
                  ? ['#1C1C1C', '#1C1C1C']
                  : ['rgba(156, 175, 136, 0.24)', 'rgba(247, 245, 239, 0.82)']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.productBody}
              >
                <Text style={styles.productName}>{p.name}</Text>
                <Text style={styles.productTagline}>{p.tagline}</Text>
                <Text style={styles.productDesc}>{p.desc}</Text>

                <View style={styles.specsContainer}>
                  <Text style={styles.specsHeading}>TECHNICAL SPECIFICATIONS</Text>
                  {p.specs.map((spec, sIdx) => (
                    <View key={sIdx} style={styles.specItem}>
                      <CheckCircle2 size={13} color={themeColors.accent} />
                      <Text style={styles.specText}>{spec}</Text>
                    </View>
                  ))}
                </View>

                <View style={styles.cardActions}>
                  <PressableScale
                    style={styles.inquireBtn}
                    onPress={() => navigateWithTransition('/contact', 'Contact', 'section')}
                    activeScale={0.96}
                  >
                    <Text style={styles.inquireBtnText}>Ask about this tool</Text>
                    <ArrowRight size={14} color={themeColors.adapt('#0B130E', themeColors.actionText)} />
                  </PressableScale>
                </View>
              </LinearGradient>
            </View>
          ))}
        </View>

        <View style={styles.tiersSection}>
          <View style={styles.tiersHeader}>
            <Text style={styles.tiersTitle}>Who uses HyGrow</Text>
          </View>
          <View style={styles.tiersGrid}>
            {useCases.map(({ title, detail }) => (
              <View key={title} style={styles.tierCard} {...(Platform.OS === 'web' && { dataSet: { hygrowPanel: 'true' } })}>
                <Text style={styles.tierName}>{title}</Text>
                <Text style={styles.productDesc}>{detail}</Text>
                <PressableScale
                  style={styles.tierBtn}
                  onPress={() => navigateWithTransition('/contact', 'Contact', 'section')}
                  activeScale={0.96}
                  accessibilityRole="button"
                >
                  <Text style={[styles.tierBtnText, styles.tierBtnTextNormal]}>Ask about HyGrow</Text>
                </PressableScale>
              </View>
            ))}
          </View>
        </View>

        <PublicFooter />
      </ScrollView>
    </View>
  );
}

const createStyles = (themeColors, viewportWidth = 360) => {
  const isMobile = (viewportWidth || 360) < 768;
  return StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  scrollContent: {
    flexGrow: 1,
  },
  heroSection: {
    paddingVertical: isMobile ? 32 : 56,
    paddingHorizontal: isMobile ? 16 : 24,
    alignItems: 'center',
    textAlign: 'center',
  },
  heroGradient: {
    maxWidth: 900,
    width: '100%',
    alignItems: 'center',
    padding: isMobile ? 20 : 32,
    borderRadius: isMobile ? 18 : 24,
    borderWidth: 1,
    borderColor: themeColors.adapt('rgba(52, 211, 153, 0.2)', themeColors.border),
  },
  heroBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: themeColors.adapt('rgba(255, 255, 255, 0.12)', themeColors.primaryGlow),
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 9999,
    borderWidth: 1,
    borderColor: themeColors.adapt('rgba(16, 185, 129, 0.25)', themeColors.border),
    marginBottom: 16,
  },
  heroBadgeText: {
    fontSize: 12,
    fontWeight: '800',
    color: themeColors.adapt('#34D399', themeColors.primaryDark),
    letterSpacing: 0.8,
  },
  heroTitle: {
    fontSize: isMobile ? 26 : 36,
    fontWeight: '900',
    color: themeColors.adapt('#F8FAF8', themeColors.text),
    letterSpacing: -0.5,
    textAlign: 'center',
    marginBottom: 14,
  },
  heroTitleAccent: {
    color: themeColors.adapt('#34D399', themeColors.primaryDark),
  },
  heroSub: {
    fontSize: isMobile ? 13 : 15,
    color: themeColors.adapt('#9CB0A2', themeColors.textSecondary),
    lineHeight: isMobile ? 20 : 24,
    textAlign: 'center',
    maxWidth: 720,
  },
  productsGrid: {
    maxWidth: 1320,
    marginHorizontal: 'auto',
    width: '100%',
    paddingHorizontal: isMobile ? 16 : 24,
    gap: isMobile ? 20 : 32,
    marginBottom: isMobile ? 36 : 64,
  },
  productCard: {
    backgroundColor: themeColors.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: themeColors.adapt('rgba(52, 211, 153, 0.22)', themeColors.border),
    overflow: 'hidden',
    ...Platform.select({
      web: {
        display: 'grid',
        gridTemplateColumns: viewportWidth > 980 ? 'minmax(320px, 460px) minmax(0, 1fr)' : 'minmax(0, 1fr)',
        boxShadow: themeColors.adapt('0 10px 30px rgba(0, 0, 0, 0.3)', '0 12px 28px rgba(10, 77, 60, 0.1)'),
      },
    }),
  },
  imageWrap: {
    height: 320,
    position: 'relative',
    backgroundColor: themeColors.surfaceMuted,
  },
  productImage: {
    width: '100%',
    height: '100%',
  },
  imageOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
  },
  productBadgeWrap: {
    position: 'absolute',
    top: 16,
    left: 16,
    backgroundColor: themeColors.adapt('rgba(255, 255, 255, 0.25)', 'rgba(247, 245, 239, 0.96)'),
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: themeColors.adapt('rgba(52, 211, 153, 0.4)', themeColors.secondaryDark),
  },
  productBadgeText: {
    fontSize: 12,
    fontWeight: '800',
    color: themeColors.adapt(themeColors.primaryLight, themeColors.primaryDark),
    letterSpacing: 0.6,
  },
  productBody: {
    padding: 28,
    justifyContent: 'center',
  },
  productName: {
    fontSize: 24,
    fontWeight: '800',
    color: themeColors.adapt('#F8FAF8', themeColors.text),
    marginBottom: 4,
  },
  productTagline: {
    fontSize: 15,
    color: themeColors.adapt('#34D399', themeColors.primaryDark),
    fontWeight: '600',
    marginBottom: 12,
  },
  productDesc: {
    fontSize: 14,
    color: themeColors.adapt('#9CB0A2', themeColors.textSecondary),
    lineHeight: 20,
    marginBottom: 20,
  },
  specsContainer: {
    backgroundColor: themeColors.adapt('rgba(5, 15, 10, 0.5)', 'rgba(156, 175, 136, 0.3)'),
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    borderColor: themeColors.adapt('rgba(52, 211, 153, 0.12)', 'rgba(105, 123, 91, 0.3)'),
    marginBottom: 20,
  },
  specsHeading: {
    fontSize: 12,
    fontWeight: '800',
    color: themeColors.adapt('#6EE7B7', themeColors.primaryDark),
    letterSpacing: 0.8,
    marginBottom: 10,
  },
  specItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginVertical: 4,
  },
  specText: {
    fontSize: 13,
    color: themeColors.primaryLight,
    fontWeight: '500',
  },
  cardActions: {
    flexDirection: 'row',
  },
  inquireBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: themeColors.action,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 10,
  },
  inquireBtnText: {
    ...buttonLabelAlignment,
    fontSize: 14,
    fontWeight: '700',
    color: themeColors.adapt('#0B130E', themeColors.actionText),
  },
  tiersSection: {
    backgroundColor: themeColors.surfaceMuted,
    paddingVertical: 56,
    paddingHorizontal: 24,
    borderTopWidth: 1,
    borderTopColor: 'rgba(52, 211, 153, 0.15)',
  },
  tiersHeader: {
    maxWidth: 800,
    marginHorizontal: 'auto',
    alignItems: 'center',
    textAlign: 'center',
    marginBottom: 40,
  },
  tiersTitle: {
    fontSize: 30,
    fontWeight: '800',
    color: themeColors.adapt('#F8FAF8', themeColors.text),
    marginBottom: 10,
  },
  tiersSub: {
    fontSize: 15,
    color: themeColors.adapt('#9CB0A2', themeColors.textSecondary),
    textAlign: 'center',
    lineHeight: 22,
  },
  tiersGrid: {
    maxWidth: 1200,
    marginHorizontal: 'auto',
    width: '100%',
    paddingHorizontal: isMobile ? 16 : 0,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: isMobile ? 16 : 24,
    justifyContent: 'center',
  },
  tierCard: {
    backgroundColor: themeColors.surfaceLight,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: themeColors.adapt('rgba(52, 211, 153, 0.18)', 'rgba(105, 123, 91, 0.35)'),
    padding: isMobile ? 18 : 24,
    flex: 1,
    minWidth: isMobile ? '100%' : 280,
    maxWidth: isMobile ? '100%' : 380,
    position: 'relative',
  },
  tierCardPopular: {
    borderColor: themeColors.adapt('#10B981', themeColors.borderActive),
    backgroundColor: themeColors.surfaceLight,
    ...Platform.select({
      web: {
        boxShadow: themeColors.adapt('0 8px 30px rgba(16, 185, 129, 0.2)', '0 8px 24px rgba(10, 77, 60, 0.12)'),
      },
    }),
  },
  tierCardActive: {},
  popularRibbon: {
    position: 'absolute',
    top: -12,
    right: 20,
    backgroundColor: themeColors.action,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
  },
  popularRibbonText: {
    fontSize: 12,
    fontWeight: '900',
    color: themeColors.adapt('#0B130E', themeColors.actionText),
    letterSpacing: 0.8,
  },
  tierName: {
    fontSize: 20,
    fontWeight: '800',
    color: themeColors.adapt('#F8FAF8', themeColors.text),
    marginBottom: 4,
  },
  tierTag: {
    fontSize: 13,
    color: themeColors.adapt('#34D399', themeColors.primaryDark),
    fontWeight: '600',
    marginBottom: 16,
  },
  tierPrice: {
    fontSize: 28,
    fontWeight: '900',
    color: themeColors.adapt('#F8FAF8', themeColors.text),
    letterSpacing: -0.5,
  },
  tierDivider: {
    height: 1,
    backgroundColor: themeColors.adapt('rgba(255, 255, 255, 0.15)', 'rgba(105, 123, 91, 0.28)'),
    marginVertical: 18,
  },
  tierFeaturesList: {
    gap: 12,
    marginBottom: 24,
  },
  tierFeatureItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  tierFeatureText: {
    fontSize: 14,
    color: themeColors.adapt('#D1D5DB', themeColors.textSecondary),
    lineHeight: 18,
  },
  tierBtn: {
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  tierBtnPopular: {
    backgroundColor: themeColors.action,
  },
  tierBtnNormal: {
    backgroundColor: themeColors.adapt('rgba(255, 255, 255, 0.06)', themeColors.action),
    borderWidth: 1,
    borderColor: themeColors.adapt('rgba(255, 255, 255, 0.12)', themeColors.action),
  },
  tierBtnText: {
    ...buttonLabelAlignment,
    fontSize: 14,
    fontWeight: '700',
  },
  tierBtnTextPopular: {
    color: themeColors.adapt('#0B130E', themeColors.actionText),
  },
  tierBtnTextNormal: {
    color: themeColors.adapt(themeColors.textSecondary, themeColors.actionText),
  },
  });
};

