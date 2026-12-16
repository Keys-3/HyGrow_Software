import { publicPages } from '../src/utils/publicSeo.mjs';
import { useState } from 'react';
import { View, Text, ScrollView, useWindowDimensions } from 'react-native';
import { Stack } from 'expo-router';
import { Plus, Minus, ArrowRight } from 'lucide-react-native';
import { PublicHeader } from '../src/components/public/PublicHeader';
import { PublicIntro, Topics, NoMatches } from '../src/components/public/PublicIntro';
import { PublicFooter } from '../src/components/public/PublicFooter';
import { PressableScale } from '../src/components/PressableScale';
import { useThemeColors } from '../src/theme/theme';
import { useNavigationTransition } from '../src/components/transitions/ScreenTransitionProvider';

const FAQ_DATA = [
  {
    id: 'hw-1',
    category: 'Hardware & IoT',
    question: 'How do I connect a station?',
    answer: 'In Manage devices, choose Add device and follow the Bluetooth pairing steps. Select a 2.4 GHz Wi-Fi network so the board can send readings to HyGrow.',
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
    answer: 'Browse and add produce to your cart without signing in. Sign in with a customer account to check out each product. You pay cash on delivery.',
  },
  { id:'mkt-2', category:'Marketplace & Orders', question:'Where can I change my delivery address?',
    answer:'Open Profile, then Delivery addresses. Enter your PIN code to find your area, or fill in the city and state yourself. You can also change the address at checkout. Existing orders keep their original delivery address.' },
  { id:'mkt-3', category:'Marketplace & Orders', question:'How do I track an order?',
    answer:'Choose Orders in the market, then open a purchase to see its status and delivery details.' },
  { id:'mkt-4', category:'Marketplace & Orders', question:'How do Deals work?',
    answer:'Find Deals in Shop. Choose a price range to compare packs, or select Price drops when a grower has lowered a price in the last seven days.' },
];

const CATEGORIES = ['All', 'Hardware & IoT', 'AI & Diagnostics', 'Marketplace & Orders'];

export default function FAQScreen() {
  const navigateWithTransition = useNavigationTransition();
  const themeColors = useThemeColors();
  const { width } = useWindowDimensions();
  const c = themeColors;
  const [activeCategory, setActiveCategory] = useState('All');
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState('hw-1');

  const toggleExpand = (id) => {
    setExpandedId((prev) => (prev === id ? null : id));
  };

  const filteredFaqs = FAQ_DATA.filter((item) => {
    const matchesCategory =
      activeCategory === 'All' || item.category.toLowerCase() === activeCategory.toLowerCase();
    const query = search.trim().toLowerCase();
    const matchesSearch =
      item.question.toLowerCase().includes(query) ||
      item.answer.toLowerCase().includes(query) ||
      item.category.toLowerCase().includes(query);
    return matchesCategory && matchesSearch;
  });

  return (
    <View style={{ flex:1, backgroundColor:c.background }}>
      <Stack.Screen options={{ headerShown: false, title: publicPages['/faq'].title }} />
      <PublicHeader activeRoute="faq" />

      <ScrollView testID="public-page-content" showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <View style={{ width:'90%', maxWidth:1080, alignSelf:'center' }}>
          <PublicIntro title="How can we" accent="help?" search={search} onSearch={setSearch} hint="Search questions and answers" />
          <Topics topics={CATEGORIES} active={activeCategory} select={next => { setActiveCategory(next); setExpandedId(null); }} />
          {!filteredFaqs.length && <NoMatches clear={() => { setSearch(''); setActiveCategory('All'); }} />}
          {filteredFaqs.map(item => {
            const expanded = expandedId === item.id;
            const Icon = expanded ? Minus : Plus;
            return <View key={item.id} style={{ borderBottomWidth:1, borderColor:c.border }}>
              <PressableScale accessibilityRole="button" accessibilityState={{ expanded }} aria-expanded={expanded}
                style={{ flexDirection:'row', gap:16, paddingVertical:20, alignItems:'center' }} onPress={() => toggleExpand(item.id)}>
                <Text style={{ fontWeight:'700', fontSize:width < 600 ? 18:20, color:expanded ? c.accent : c.text, flex:1 }}>{item.question}</Text>
                <Icon size={20} color={c.accent} />
              </PressableScale>
              {expanded && <Text style={{ fontSize:16, color:c.textSecondary, lineHeight:26, paddingBottom:24, maxWidth:790 }}>{item.answer}</Text>}
            </View>;
          })}
          <PressableScale accessibilityRole="button" style={{ marginTop:20, minHeight:48, alignSelf:'flex-start', alignItems:'center', gap:10, flexDirection:'row' }}
            onPress={() => navigateWithTransition('/contact','Contact','section')}>
            <Text style={{ fontSize:16, color:c.accent, fontWeight:'700' }}>Contact the team</Text><ArrowRight color={c.accent} size={17} />
          </PressableScale>
        </View>
        <PublicFooter />
      </ScrollView>
    </View>
  );
}
