import { publicPages } from '../src/utils/publicSeo.mjs';
import SafeImage from '../src/components/SafeImage';
import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,

  Modal,
  Platform,
  useWindowDimensions,
} from 'react-native';
import { Stack } from 'expo-router';
import {
  Clock,
  Calendar,
  User,
  ArrowRight,
  X,
  Tag,
} from 'lucide-react-native';
import { PublicHeader } from '../src/components/public/PublicHeader';
import { PublicIntro, Topics, NoMatches } from '../src/components/public/PublicIntro';
import { PublicFooter } from '../src/components/public/PublicFooter';
import { PressableScale } from '../src/components/PressableScale';
import { displayFont, useThemeColors, buttonLabelAlignment } from '../src/theme/theme';

const ARTICLES = [
  {
    id: 'mastering-vpd',
    title: 'Mastering Vapor Pressure Deficit (VPD) in Closed-Loop Hydroponics',
    category: 'Agronomy',
    readTime: '6 min read',
    date: 'Nov 12, 2026',
    author: 'Dr. Aris Thorne',
    authorRole: 'Head of Crop Science',
    image: require('../assets/crops/lettuce.jpg'),
    excerpt: 'Why measuring temperature and relative humidity separately fails crop transpiration, and how targeting a 0.8–1.2 kPa VPD window accelerates calcium translocation.',
    content: [
      'In high-density hydroponic cultivation, relative humidity (RH) is rarely an accurate proxy for crop transpiration stress. Plants experience microclimatic boundary layers governed primarily by Vapor Pressure Deficit (VPD) — the difference between the moisture pressure inside the saturated foliar stomata and the ambient canopy air.',
      'When VPD drops below 0.4 kPa, ambient air is near saturation. Transpiration slows to a crawl, stalling xylem flow and preventing calcium from reaching new leaf tips — directly triggering tip-burn in leafy greens and blossom-end rot in fruiting crops.',
      'Conversely, when VPD exceeds 1.5 kPa in warm greenhouses, stomata close defensively to prevent dehydration, starving the photosynthetic machinery of ambient CO2. HyGrow autonomous telemetry continuously fuses dry-bulb temperature, leaf temperature, and capacitive humidity sensors to modulate misting nozzles and exhaust louvers in real-time, locking VPD into the golden 0.9–1.1 kPa band.',
    ],
  },
  {
    id: 'nutrient-reservoir-tds',
    title: 'Reading TDS in a Hydroponic Reservoir',
    category: 'Agronomy',
    readTime: '8 min read',
    date: 'Nov 08, 2026',
    author: 'HyGrow Team',
    authorRole: 'Project notes',
    image: require('../assets/images/slide2.jpg'),
    excerpt: 'What the reservoir reading can tell you about changes in dissolved solids.',
    content: [
      'HyGrow records the reservoir’s total dissolved solids reading in parts per million (ppm). Follow changes over time and record when you top up, replace, or add nutrients to the reservoir.',
      'Water and nutrient uptake can change the concentration in different ways. Use TDS alongside pH, water level, and crop observations when reviewing a change.',
      'A TDS reading cannot identify individual nutrients. Use it as one input when deciding whether to adjust the solution.',
    ],
  },
  {
    id: 'edge-ai-pathogens',
    title: 'Edge-AI Foliar Recognition: Detecting Pathogens 48 Hours Before Lesions Form',
    category: 'AI & Vision',
    readTime: '7 min read',
    date: 'Nov 03, 2026',
    author: 'Kiran Patel',
    authorRole: 'Computer Vision Architect',
    image: require('../assets/crops/basil.jpg'),
    excerpt: 'How localized convolutional neural networks and multi-spectral indices spot microscopic Pythium and Powdery Mildew before crop-wide damage occurs.',
    content: [
      'Visual scouting in commercial greenhouses is labor-intensive and inherently reactive: by the time an agronomist sees yellow chlorotic blotches or powdery mildew sporulation, millions of fungal spores have already dispersed throughout the ventilation stream.',
      'HyGrow Quantum Vision scanner captures high-resolution canopy photography, extracting color-channel ratios that highlight early chlorophyll breakdown and moisture loss in the spongy mesophyll layer.',
      'Because inference executes directly on the greenhouse gateway, growers receive immediate alerts with organic treatment recipes (such as potassium bicarbonate foliar sprays or Bacillus subtilis inoculants) with zero delay.',
    ],
  },
  {
    id: 'offline-first-iot',
    title: 'Surviving Power & Wi-Fi Dropouts with Offline-First IoT Firmware',
    category: 'IoT Engineering',
    readTime: '5 min read',
    date: 'Oct 28, 2026',
    author: 'Devin Vance',
    authorRole: 'Embedded Firmware Lead',
    image: require('../assets/images/slide3.jpg'),
    excerpt: 'Architecting ESP32-S3 controllers with ring buffers, flash wear-leveling, and local PID fallback loops when cloud connections sever.',
    content: [
      'Agricultural facilities are notorious for hostile electrical grids and patchy rural cellular coverage. If a smart controller depends on constant cloud round-trips to turn on an irrigation pump, a 20-minute router reboot can desiccate an entire rack of sensitive Butterhead lettuce.',
      'HyGrow S3 firmware is designed strictly "offline-first". All vital dosing, lighting, and aeration schedules execute within local FreeRTOS tasks. Telemetry readings write into a local ring-buffer flash partition capable of buffering 72 hours of continuous readings.',
      'The moment internet connectivity is restored, the gateway performs authenticated delta-syncing with cloud Firestore, preventing gaps in historical analytics without duplicating observations.',
    ],
  },
  {
    id: 'zero-pesticide-urban',
    title: 'Zero Pesticides, 12-Hour Farm-to-Door: The Hyperlocal Produce Model',
    category: 'Farm Economics',
    readTime: '6 min read',
    date: 'Oct 20, 2026',
    author: 'Nisha Sundaram',
    authorRole: 'Supply Chain Director',
    image: require('../assets/crops/strawberry.jpg'),
    excerpt: 'Eliminating the 2,000-kilometer cold-chain: how decentralized hydroponic polyhouses deliver fresher, nutrient-dense produce directly to consumers.',
    content: [
      'Supermarket produce spends an average of 4 to 8 days in refrigerated shipping containers, during which vitamin C and volatile terpenes degrade by up to 50%.',
      'By placing closed-loop hydroponic polyhouses within 25 kilometers of metropolitan centers and linking inventory directly to local buyers via HyGrow Market, harvest-to-table transit drops under 12 hours.',
      'The produce retains its living root ball, eliminating the need for post-harvest chemical washing or artificial preservatives.',
    ],
  },
];

const CATEGORIES = ['All', 'Agronomy', 'AI & Vision', 'IoT Engineering', 'Farm Economics'];

export default function BlogsScreen() {

  const themeColors = useThemeColors();
  const { width } = useWindowDimensions();
  const styles = useMemo(() => createStyles(themeColors, width), [themeColors, width]);
  const [activeCategory, setActiveCategory] = useState('All');
  const [search, setSearch] = useState('');
  const [activeArticle, setActiveArticle] = useState(null);

  const filteredArticles = ARTICLES.filter((article) => {
    const matchesCategory =
      activeCategory === 'All' || article.category.toLowerCase() === activeCategory.toLowerCase();
    const query = search.trim().toLowerCase();
    const matchesSearch =
      article.title.toLowerCase().includes(query) || article.category.toLowerCase().includes(query) ||
      article.excerpt.toLowerCase().includes(query) ||
      article.author.toLowerCase().includes(query);
    return matchesCategory && matchesSearch;
  });

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ headerShown: false, title: publicPages['/blogs'].title }} />
      <PublicHeader activeRoute="blogs" />

      <ScrollView testID="public-page-content" showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        {/* Hero Section */}
        <View style={styles.readingWidth}>
          <PublicIntro title="Growing" accent="guides." subtitle="Field notes on hydroponics, plant health and farm technology."
            search={search} onSearch={setSearch} hint="Search research by topic or author" />
          <Topics topics={CATEGORIES} active={activeCategory} select={setActiveCategory} />
          {!filteredArticles.length && <NoMatches clear={() => { setSearch(''); setActiveCategory('All'); }} />}
        </View>
        <View style={styles.articlesGrid}>
          {filteredArticles.map((article, index) => (
            <PressableScale
              key={article.id}
              accessibilityRole="button" accessibilityLabel={article.title}
              style={[styles.articleCard, index === 0 && width >= 800 && styles.feature]} {...(Platform.OS === 'web' && { dataSet: { hygrowPanel: 'true' } })}
              onPress={() => setActiveArticle(article)}
              activeScale={0.98}
            >
              <View style={[styles.articleImageWrap, index === 0 && width >= 800 && styles.featurePhoto]}>
                <SafeImage source={article.image} style={styles.articleImage} resizeMode="cover" />
                <View style={styles.categoryBadge}>
                  <Text style={styles.categoryBadgeText}>{article.category}</Text>
                </View>
              </View>

              <View style={[styles.articleBody, index === 0 && width >= 800 && { flex:1 }]}>
                <View style={styles.metaRow}>
                  <View style={styles.metaItem}>
                    <Calendar size={12} color={themeColors.textSecondary} />
                    <Text style={styles.metaText}>{article.date}</Text>
                  </View>
                  <Text style={styles.metaDot}>•</Text>
                  <View style={styles.metaItem}>
                    <Clock size={12} color={themeColors.textSecondary} />
                    <Text style={styles.metaText}>{article.readTime}</Text>
                  </View>
                </View>

                <Text style={[styles.articleTitle, index === 0 && width >= 800 && styles.featureTitle]}>{article.title}</Text>
                <Text style={styles.articleExcerpt}>
                  {article.excerpt}
                </Text>

                <View style={styles.authorRow}>
                  <View style={styles.authorAvatar}>
                    <User size={13} color={themeColors.accent} />
                  </View>
                  <View>
                    <Text style={styles.authorName}>{article.author}</Text>
                    <Text style={styles.authorRole}>{article.authorRole}</Text>
                  </View>
                  <View style={styles.readMoreArrow}>
                    <ArrowRight size={14} color={themeColors.accent} />
                  </View>
                </View>
              </View>
            </PressableScale>
          ))}
        </View>

        <PublicFooter />
      </ScrollView>

      {/* Article Detail Reading Modal */}
      {activeArticle && (
        <Modal
          visible={!!activeArticle}
          animationType="fade"
          transparent
          onRequestClose={() => setActiveArticle(null)}
        >
          <View style={styles.modalBackdrop}>
            <View style={styles.modalCard}>
              <View style={styles.modalHeader}>
                <View style={styles.modalBadge}>
                  <Tag size={12} color={themeColors.accent} />
                  <Text style={styles.modalBadgeText}>{activeArticle.category}</Text>
                </View>
                <PressableScale
                  accessibilityRole="button" accessibilityLabel="Close article" style={styles.closeBtn}
                  onPress={() => setActiveArticle(null)}
                  activeScale={0.92}
                >
                  <X size={18} color={themeColors.text} />
                </PressableScale>
              </View>

              <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.modalScroll}>
                <SafeImage
                  source={activeArticle.image}
                  style={styles.modalImage}
                  resizeMode="cover"
                />

                <Text style={styles.modalTitle}>{activeArticle.title}</Text>

                <View style={styles.modalAuthorRow}>
                  <View style={styles.authorAvatarLarge}>
                    <User size={16} color={themeColors.accent} />
                  </View>
                  <View>
                    <Text style={styles.modalAuthorName}>{activeArticle.author}</Text>
                    <Text style={styles.modalAuthorRole}>{activeArticle.authorRole} · {activeArticle.date}</Text>
                  </View>
                </View>

                <View style={styles.articleDivider} />

                {activeArticle.content.map((paragraph, pIdx) => (
                  <Text key={pIdx} style={styles.articleParagraph}>
                    {paragraph}
                  </Text>
                ))}

                <View style={styles.modalActions}>
                  <PressableScale
                    accessibilityRole="button" style={styles.doneBtn}
                    onPress={() => setActiveArticle(null)}
                    activeScale={0.96}
                  >
                    <Text style={styles.doneBtnText}>Close Article</Text>
                  </PressableScale>
                </View>
              </ScrollView>
            </View>
          </View>
        </Modal>
      )}
    </View>
  );
}

const createStyles = (themeColors, width = 360) => {
  const isMobile = width < 680;
  return StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: themeColors.background,
  },
  scrollContent: {
    flexGrow: 1,
  },
  readingWidth:{ width:'90%', maxWidth:1240, alignSelf:'center' },
  articlesGrid:{ width:'90%', maxWidth:1240, alignSelf:'center', flexDirection:'row', flexWrap:'wrap', gap:22 },
  articleCard:{ overflow:'hidden', minWidth:0, width:isMobile ? '100%' : '48%', flexGrow:1,
    backgroundColor:themeColors.surface, borderRadius:18, borderColor:themeColors.border, borderWidth:1 },
  feature:{ width:'100%', flexDirection:'row', alignItems:'stretch' },
  featurePhoto:{ width:'42%', height:'auto', minHeight:295 },
  featureTitle:{ fontFamily:displayFont, fontSize:30, lineHeight:37, fontWeight:'600', letterSpacing:-1 },
  articleImageWrap: {
    height: 190,
    position: 'relative',
    backgroundColor: themeColors.surfaceMuted,
  },
  articleImage: {
    position:'absolute',
    width: '100%',
    height: '100%',
  },
  categoryBadge: {
    position: 'absolute',
    top: 14,
    left: 14,
    backgroundColor: themeColors.warm,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: themeColors.border,
  },
  categoryBadgeText: {
    fontSize: 12,
    fontWeight: '800',
    color: themeColors.accent,
  },
  articleBody: {
    flexGrow:1, flexShrink:1, minWidth:0, flexBasis:'auto', justifyContent:'center', padding: isMobile ? 16 : 26,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 10,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  metaText: {
    fontSize: 12,
    color: themeColors.textSecondary,
  },
  metaDot: {
    color: themeColors.textMuted,
    fontSize: 12,
  },
  articleTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: themeColors.text,
    lineHeight: 24,
    marginBottom: 8,
  },
  articleExcerpt: {
    fontSize: 14,
    color: themeColors.textSecondary,
    lineHeight: 20,
    marginBottom: 18,
  },
  authorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: themeColors.border,
  },
  authorAvatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: themeColors.activeTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  authorName: {
    fontSize: 14,
    fontWeight: '700',
    color: themeColors.text,
  },
  authorRole: {
    fontSize: 12,
    color: themeColors.textMuted,
  },
  readMoreArrow: {
    marginLeft: 'auto',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.85)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    backgroundColor: themeColors.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: themeColors.border,
    maxWidth: 760,
    width: '100%',
    maxHeight: '90%',
    overflow: 'hidden',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: themeColors.border,
  },
  modalBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  modalBadgeText: {
    fontSize: 14,
    fontWeight: '800',
    color: themeColors.accent,
  },
  closeBtn: {
    minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center',
    borderRadius: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  modalScroll: {
    padding: 24,
  },
  modalImage: {
    width: '100%',
    height: 240,
    borderRadius: 14,
    marginBottom: 20,
  },
  modalTitle: {
    fontSize: 24,
    fontWeight: '900',
    color: themeColors.text,
    lineHeight: 32,
    marginBottom: 14,
  },
  modalAuthorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 16,
  },
  authorAvatarLarge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: themeColors.activeTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalAuthorName: {
    fontSize: 15,
    fontWeight: '700',
    color: themeColors.text,
  },
  modalAuthorRole: {
    fontSize: 12,
    color: themeColors.textSecondary,
  },
  articleDivider: {
    height: 1,
    backgroundColor: themeColors.border,
    marginVertical: 18,
  },
  articleParagraph: {
    fontSize: 15,
    color: themeColors.textSecondary,
    lineHeight: 24,
    marginBottom: 16,
  },
  modalActions: {
    marginTop: 20,
    alignItems: 'center',
  },
  doneBtn: {
    backgroundColor: themeColors.action,
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 10,
  },
  doneBtnText: {
    ...buttonLabelAlignment,
    fontSize: 14,
    fontWeight: '700',
    color: themeColors.actionText,
  },
  });
};

