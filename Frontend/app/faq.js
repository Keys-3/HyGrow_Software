import { publicPages } from '../src/utils/publicSeo.mjs';
import React, { useState, useMemo } from 'react';
import { View, Text, StyleSheet, ScrollView, TextInput, Platform, useWindowDimensions } from 'react-native';
import { Stack } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import {
  HelpCircle,
  Search,
  ChevronDown,
  ChevronUp,
  Cpu,
  FlaskConical,
  Bot,
  ShoppingBag,
  ShieldCheck,
  Send,
  ArrowRight,
  X,
  Sparkles,
} from 'lucide-react-native';
import { PublicHeader } from '../src/components/public/PublicHeader';
import { PublicControlGroup } from '../src/components/public/PublicControlGroup';
import { PublicFooter } from '../src/components/public/PublicFooter';
import { PressableScale } from '../src/components/PressableScale';
import { useThemeColors, buttonLabelAlignment } from '../src/theme/theme';
import { useNavigationTransition } from '../src/components/transitions/ScreenTransitionProvider';

const FAQ_DATA = [
  {
    id: 'hw-1',
    category: 'Hardware & IoT',
    question: 'How do I connect a station?',
    answer: 'On a new station, join its HyGrow-Setup network and configure your 2.4 GHz Wi-Fi in Device Doctor. Once connected, the station can upload sensor readings to Firebase.',
  },
  {
    id: 'hw-2',
    category: 'Hardware & IoT',
    question: 'What works when the internet goes out?',
    answer: 'Device Doctor can show current readings while your phone and station are on the same local network. The app uses a configured LAN connection where it is supported and shows when readings are out of date.',
  },
  {
    id: 'hw-3',
    category: 'Hardware & IoT',
    question: 'Where can I calibrate my sensors?',
    answer: 'Open Device Doctor on your station and follow its calibration instructions for the connected sensor.',
  },
  {
    id: 'ai-1',
    category: 'AI & Diagnostics',
    question: 'What does a leaf photo check tell me?',
    answer: 'The app can flag possible signs of a plant-health issue. Use the result as a starting point for checking the plant and its growing conditions.',
  },
  {
    id: 'ai-2',
    category: 'AI & Diagnostics',
    question: 'How do yield estimates work?',
    answer: 'Enter your crop and growing conditions to explore a yield estimate. Actual harvests depend on conditions throughout the crop cycle.',
  },
  {
    id: 'mkt-1',
    category: 'Marketplace & Orders',
    question: 'How do I shop for produce?',
    answer: 'Sign in to browse current listings, see availability, and place an order. The listing shows the grower and the options available at checkout.',
  },
];

const CATEGORIES = ['All', 'Hardware & IoT', 'AI & Diagnostics', 'Marketplace & Orders'];

export default function FAQScreen() {
  const navigateWithTransition = useNavigationTransition();
  const themeColors = useThemeColors();
  const { width } = useWindowDimensions();
  const styles = useMemo(() => createStyles(themeColors, width), [themeColors, width]);
  const [activeCategory, setActiveCategory] = useState('All');
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState('hw-1');

  const toggleExpand = (id) => {
    setExpandedId((prev) => (prev === id ? null : id));
  };

  const filteredFaqs = FAQ_DATA.filter((item) => {
    const matchesCategory =
      activeCategory === 'All' || item.category.toLowerCase() === activeCategory.toLowerCase();
    const query = search.toLowerCase();
    const matchesSearch =
      item.question.toLowerCase().includes(query) ||
      item.answer.toLowerCase().includes(query) ||
      item.category.toLowerCase().includes(query);
    return matchesCategory && matchesSearch;
  });

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ headerShown: false, title: publicPages['/faq'].title }} />
      <PublicHeader activeRoute="faq" />

      <ScrollView testID="public-page-content" showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        {/* Hero Section */}
        <View style={styles.heroSection}>
          <LinearGradient colors={themeColors.globalBackground} style={styles.heroGradient}>
            <View style={styles.heroBadge}>
              <HelpCircle size={12} color={themeColors.accent} />
              <Text style={styles.heroBadgeText}>HYGROW HELP</Text>
            </View>
            <Text style={styles.heroTitle} accessibilityRole="header" aria-level={1}>
              Frequently Asked <Text style={styles.heroTitleAccent}>Questions</Text>
            </Text>
            <Text style={styles.heroSub}>
              Everything you need to know about setting up the S3 hardware hub, automated nutrient dosing, foliar AI diagnostics, and local produce fulfillment.
            </Text>
          </LinearGradient>
        </View>

        {/* Filter and Search Bar */}
        <View style={styles.filterSection}>
          <View style={styles.searchBox}>
            <Search size={16} color={themeColors.textSecondary} />
            <TextInput
              style={styles.searchInput}
              placeholder="Search questions by keyword, sensor name, or topic..."
              placeholderTextColor={themeColors.textMuted}
              value={search}
              onChangeText={setSearch}
            />
            {search.length > 0 && (
              <PressableScale onPress={() => setSearch('')}>
                <X size={16} color={themeColors.textSecondary} />
              </PressableScale>
            )}
          </View>

          <PublicControlGroup label="Filter help topics" columns={width < 600 ? 2 : undefined}>
            {CATEGORIES.map((cat) => {
              const isActive = activeCategory === cat;
              return (
                <PressableScale
                  key={cat}
                  onPress={() => setActiveCategory(cat)}
                  style={[styles.catPill, isActive && styles.catPillActive]}
                  activeScale={0.96}
                  accessibilityRole="button"
                  aria-pressed={isActive}
                >
                  <Text style={[styles.catPillText, isActive && styles.catPillTextActive]}>
                    {cat}
                  </Text>
                </PressableScale>
              );
            })}
          </PublicControlGroup>
        </View>

        {/* FAQ Accordion List */}
        <View style={styles.faqList}>
          {filteredFaqs.map((faq) => {
            const isExpanded = expandedId === faq.id;
            return (
              <View
                key={faq.id}
                style={[styles.faqItem, isExpanded && styles.faqItemExpanded]}
              >
                <PressableScale
                  style={styles.faqHeader}
                  onPress={() => toggleExpand(faq.id)}
                  activeScale={0.99}
                >
                  <View style={styles.questionBlock}>
                    <View style={styles.categoryTag}>
                      <Text style={styles.categoryTagText}>{faq.category.toUpperCase()}</Text>
                    </View>
                    <Text style={styles.questionText}>{faq.question}</Text>
                  </View>
                  <View style={[styles.expandIconWrap, isExpanded && styles.expandIconWrapActive]}>
                    {isExpanded ? (
                      <ChevronUp size={18} color={themeColors.accent} />
                    ) : (
                      <ChevronDown size={18} color={themeColors.textSecondary} />
                    )}
                  </View>
                </PressableScale>

                {isExpanded && (
                  <View style={styles.faqBody}>
                    <View style={styles.divider} />
                    <Text style={styles.answerText}>{faq.answer}</Text>
                  </View>
                )}
              </View>
            );
          })}
        </View>

        {/* Still Have Questions CTA */}
        <View style={styles.stillQuestionsSection}>
          <View style={styles.stillQuestionsCard}>
            <View style={styles.stillIntro}>
              <View style={styles.stillIconWrap}>
                <Send size={24} color={themeColors.accent} />
              </View>
              <View style={styles.stillTextBlock}>
                <Text style={styles.stillTitle}>Need more help?</Text>
                <Text style={styles.stillDesc}>
                  Our agricultural engineering and software team is ready to analyze your greenhouse blueprint.
                </Text>
              </View>
            </View>
            <PressableScale
              style={styles.stillBtn}
              onPress={() => navigateWithTransition('/contact', 'Contact', 'section')}
              activeScale={0.96}
            >
              <Text style={styles.stillBtnText}>Contact HyGrow</Text>
              <ArrowRight size={14} color={themeColors.adapt('#0B130E', themeColors.actionText)} />
            </PressableScale>
          </View>
        </View>

        <PublicFooter />
      </ScrollView>
    </View>
  );
}

const createStyles = (themeColors, width = 360) => {
  const isMobile = width < 768;
  return StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: themeColors.adapt('#121212', themeColors.background),
  },
  scrollContent: {
    flexGrow: 1,
  },
  heroSection: {
    paddingVertical: isMobile ? 32 : 56,
    paddingHorizontal: isMobile ? 16 : 24,
    alignItems: 'center',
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
    color: themeColors.adapt('#34D399', themeColors.primaryLight),
    letterSpacing: 0.8,
  },
  heroTitle: {
    fontSize: isMobile ? 26 : 34,
    fontWeight: '900',
    color: themeColors.adapt('#F8FAF8', themeColors.text),
    letterSpacing: -0.5,
    textAlign: 'center',
    marginBottom: 14,
  },
  heroTitleAccent: {
    color: themeColors.adapt('#34D399', themeColors.primaryLight),
  },
  heroSub: {
    fontSize: isMobile ? 13 : 15,
    color: themeColors.adapt('#9CB0A2', themeColors.textSecondary),
    lineHeight: isMobile ? 20 : 24,
    textAlign: 'center',
    maxWidth: 720,
  },
  filterSection: {
    maxWidth: 1080,
    marginHorizontal: 'auto',
    width: '100%',
    paddingHorizontal: isMobile ? 16 : 24,
    marginBottom: isMobile ? 24 : 36,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: themeColors.adapt('#1C1C1C', themeColors.surface),
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: themeColors.adapt('rgba(52, 211, 153, 0.2)', themeColors.border),
    marginBottom: 16,
    gap: 10,
  },
  searchInput: {
    flex: 1,
    color: themeColors.adapt('#F8FAF8', themeColors.text),
    fontSize: 15,
  },
  catPill: {
    backgroundColor: themeColors.adapt('#1C1C1C', themeColors.surface),
    paddingHorizontal: 14,
    paddingVertical: 8,
    minHeight: width < 600 ? 52 : 44,
    flexGrow: width < 600 ? 1 : undefined,
    justifyContent: 'center',
    borderRadius: 9999,
    borderWidth: 1,
    borderColor: 'rgba(52, 211, 153, 0.15)',
  },
  catPillActive: {
    backgroundColor: themeColors.secondary,
    borderColor: themeColors.adapt('#10B981', themeColors.borderActive),
  },
  catPillText: {
    fontSize: 13,
    textAlign: 'center',
    color: themeColors.adapt('#9CB0A2', themeColors.textSecondary),
    fontWeight: '600',
  },
  catPillTextActive: {
    color: themeColors.adapt('#0B130E', themeColors.actionText),
    fontWeight: '700',
  },
  faqList: {
    maxWidth: 1080,
    marginHorizontal: 'auto',
    width: '100%',
    paddingHorizontal: isMobile ? 16 : 24,
    gap: isMobile ? 12 : 16,
    marginBottom: isMobile ? 36 : 56,
  },
  faqItem: {
    backgroundColor: themeColors.adapt('#1C1C1C', themeColors.surface),
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(52, 211, 153, 0.16)',
    overflow: 'hidden',
  },
  faqItemExpanded: {
    borderColor: 'rgba(52, 211, 153, 0.35)',
    backgroundColor: themeColors.adapt('#0E2116', themeColors.surfaceMuted),
  },
  faqHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 20,
    gap: 16,
  },
  questionBlock: {
    flex: 1,
  },
  categoryTag: {
    alignSelf: 'flex-start',
    backgroundColor: themeColors.adapt('rgba(255, 255, 255, 0.12)', themeColors.primaryGlow),
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 4,
    marginBottom: 8,
  },
  categoryTagText: {
    fontSize: 12,
    fontWeight: '800',
    color: themeColors.adapt('#34D399', themeColors.primaryLight),
    letterSpacing: 0.6,
  },
  questionText: {
    fontSize: 18,
    fontWeight: '700',
    color: themeColors.adapt('#F8FAF8', themeColors.text),
    lineHeight: 22,
  },
  expandIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  expandIconWrapActive: {
    backgroundColor: themeColors.adapt('rgba(255, 255, 255, 0.18)', themeColors.primaryGlow),
  },
  faqBody: {
    paddingHorizontal: 20,
    paddingBottom: 20,
  },
  divider: {
    height: 1,
    backgroundColor: 'rgba(52, 211, 153, 0.12)',
    marginBottom: 14,
  },
  answerText: {
    fontSize: 15,
    color: themeColors.primaryLight,
    lineHeight: 22,
  },
  stillQuestionsSection: {
    maxWidth: 1080,
    marginHorizontal: 'auto',
    width: '100%',
    paddingHorizontal: isMobile ? 16 : 24,
    marginBottom: isMobile ? 36 : 64,
  },
  stillQuestionsCard: {
    backgroundColor: themeColors.adapt('#1C1C1C', themeColors.surface),
    borderRadius: 20,
    borderWidth: 1,
    borderColor: themeColors.adapt('rgba(52, 211, 153, 0.25)', themeColors.border),
    padding: isMobile ? 20 : 28,
    flexDirection: isMobile ? 'column' : 'row',
    alignItems: isMobile ? 'stretch' : 'center',
    gap: isMobile ? 16 : 20,
  },
  stillIntro: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12 },
  stillIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: themeColors.adapt('rgba(255, 255, 255, 0.15)', themeColors.primaryGlow),
    alignItems: 'center',
    justifyContent: 'center',
  },
  stillTextBlock: {
    flex: 1,
    minWidth: 0,
  },
  stillTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: themeColors.adapt('#F8FAF8', themeColors.text),
    marginBottom: 4,
  },
  stillDesc: {
    fontSize: 14,
    color: themeColors.adapt('#9CB0A2', themeColors.textSecondary),
    lineHeight: 20,
  },
  stillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: themeColors.action,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 10,
    minHeight: 44,
  },
  stillBtnText: {
    ...buttonLabelAlignment,
    fontSize: 14,
    fontWeight: '700',
    color: themeColors.adapt('#0B130E', themeColors.actionText),
  },
  });
};

