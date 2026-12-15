import { publicPages } from '../src/utils/publicSeo.mjs';
import SafeImage from '../src/components/SafeImage';
import { useState } from 'react';
import { View, Text, ScrollView, useWindowDimensions } from 'react-native';
import { Stack } from 'expo-router';
import { Check, ArrowRight } from 'lucide-react-native';
import { PublicIntro, Topics } from '../src/components/public/PublicIntro';
import { PublicHeader } from '../src/components/public/PublicHeader';
import { PublicFooter } from '../src/components/public/PublicFooter';
import { PressableScale } from '../src/components/PressableScale';
import { displayFont, useThemeColors } from '../src/theme/theme';
import { useNavigationTransition } from '../src/components/transitions/ScreenTransitionProvider';

export default function ProductsScreen() {
  const navigateWithTransition = useNavigationTransition();
  const { width: viewportWidth } = useWindowDimensions();
  const c = useThemeColors();
  const [active, setActive] = useState('Controller');
  const products = [
    {
      id: 'controller-s3',
      name: 'HyGrow S3 Controller',
      tagline: 'Hydroponic monitoring station',
      image: require('../assets/images/grow-station.webp'),
      badge: 'HARDWARE',
      desc: 'Read connected water and air sensors from an ESP32-S3 controller. Use Device Doctor for local readings, calibration, and diagnostics.',
      specs: ['2.4 GHz Wi-Fi', 'pH, TDS, temperature, and humidity when sensors are connected', 'Local monitoring and HyGrow Cloud uploads'],
    },
    {
      id: 'grower',
      name: 'HyGrow Grower App',
      tagline: 'Crop records and inventory',
      image: require('../assets/images/slide2.jpg'),
      badge: 'APP',
      desc: 'See sensor readings, track plant logs, and manage produce inventory in a HyGrow account.',
      specs: ['Plant logs with photos', 'Sensor charts and daily summaries', 'Produce listings and orders'],
    },
    {
      id: 'vision-ai',
      name: 'Plant Health and Yield Tools',
      tagline: 'Leaf photo analysis and yield estimates',
      image: require('../assets/crops/tomato.jpg'),
      badge: 'AI TOOLS',
      desc: 'Submit a leaf photo for suggestions to investigate, or enter crop conditions for a yield estimate.',
      specs: ['Leaf photo checks', 'Yield estimates from crop inputs'],
    },
  ];

  const topics = ['Controller', 'Grower app', 'Plant health'];
  const product = products[topics.indexOf(active)];
  const compact = viewportWidth < 820;
  return <View style={{ flex:1, backgroundColor:c.background }}>
    <Stack.Screen options={{ headerShown:false, title:publicPages['/products'].title }} />
    <PublicHeader activeRoute="products" />
    <ScrollView testID="public-page-content" showsVerticalScrollIndicator={false}>
      <View style={{ width:'90%', maxWidth:1300, alignSelf:'center' }}>
        <PublicIntro title="Growing" accent="technology." subtitle="Explore the station, the app and the tools for checking your crops." />
        <Topics topics={topics} active={active} select={setActive} />
        <View style={{ flexDirection:compact ? 'column' : 'row', alignItems:'center', gap:compact ? 22 : 52, paddingVertical:12 }}>
          <View style={{ width:compact ? '100%' : '49%', aspectRatio:compact ? 1.65 : 1.25, borderRadius:22, overflow:'hidden', backgroundColor:c.surfaceLight }}>
            <SafeImage source={product.image} accessibilityLabel={product.tagline} style={{ width:'100%', height:'100%', position:'absolute' }}
              resizeMode={active === 'Controller' ? 'contain':'cover'} />
          </View>
          <View style={{ flexShrink:1, width:compact ? '100%':'47%', gap:16 }} accessibilityLiveRegion="polite">
            <Text style={{ color:c.accent, fontSize:14, fontWeight:'700' }}>{product.tagline}</Text>
            <Text role="heading" aria-level={2} style={{ color:c.text, fontSize:compact ? 28 : 36, fontFamily:displayFont, fontWeight:'600', letterSpacing:-1 }}>{product.name}</Text>
            <Text style={{ color:c.textSecondary, fontSize:16, lineHeight:25 }}>{product.desc}</Text>
            {product.specs.map(spec => <View key={spec} style={{ flexDirection:'row', gap:12, alignItems:'center', paddingTop:12, borderTopWidth:1, borderColor:c.border }}>
              <Check size={17} color={c.accent} /><Text style={{ color:c.text, flex:1, lineHeight:22, fontSize:16 }}>{spec}</Text>
            </View>)}
            <PressableScale accessibilityRole="button" style={{ minHeight:48, marginTop:8, paddingHorizontal:20, backgroundColor:c.action, borderRadius:24, alignSelf:'flex-start', flexDirection:'row', gap:12, alignItems:'center' }}
              onPress={() => navigateWithTransition('/contact','Contact','section')}>
              <Text style={{ color:c.actionText, fontWeight:'700', fontSize:14 }}>Ask about this tool</Text><ArrowRight size={17} color={c.actionText} />
            </PressableScale>
          </View>
        </View>
      </View>
      <PublicFooter />
    </ScrollView>
  </View>;
}
