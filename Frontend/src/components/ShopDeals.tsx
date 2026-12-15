import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { ArrowRight, Tags } from 'lucide-react-native';
import { displayFont, useThemeColors } from '../theme/theme';
import { dealLabels, searchProducts, type Product } from '../utils/marketShop';
import { getProduceImageSource } from '../utils/produceImages';
import { useMarketCart } from './MarketCart';
import { BotanicalSprig } from './BotanicalSprig';
import { PressableScale } from './PressableScale';
import SafeImage from './SafeImage';

const bands = Object.keys(dealLabels) as (keyof typeof dealLabels)[];

export function ShopDeals({ listings, now, mobile }: { listings: Product[]; now: number; mobile: boolean }) {
  const { filters, filter } = useMarketCart();
  const c = useThemeColors();
  const groups = useMemo(() => bands.map(deal => ({
    deal, products: searchProducts(listings, { ...filters, deal }, now),
  })).filter(group => group.products.length), [listings, filters, now]);
  if (!groups.length) return null;
  return <View style={{ gap:8, paddingBottom:mobile ? 6 : 12 }}>
    <View style={styles.heading}>
      <Tags size={18} color={c.accent} />
      <Text accessibilityRole="header" aria-level={2} style={{ color:c.text, fontSize:16, fontWeight:'700' }}>Deals</Text>
    </View>
    <View style={styles.offers}>
      {groups.map(({ deal, products },i) => {
        const count = products.length + (products.length === 1 ? ' product' : ' products');
        const label = dealLabels[deal];
        const product = products[0];
        const backgroundColor = (c.isDarkMode ? ['#262626','#202020','#292929'] : ['#F5DFC0','#F1E2D7','#EAE3CE'])[i];
        return <PressableScale key={deal} accessibilityRole="button" accessibilityLabel={label + ', ' + count}
          testID={'shop-deal-' + deal} onPress={() => filter({ deal })}
          style={[styles.band, { backgroundColor, borderColor:c.border }, mobile && styles.small]}>
          <View pointerEvents="none" style={styles.crop}>
            <View style={[styles.art, mobile && styles.smallArt]}>
              {!mobile && groups.length < 3 && <BotanicalSprig width={68} mirror />}
              <SafeImage source={getProduceImageSource(product.title, product.category, product.image_url)}
                resizeMode="cover" style={[styles.thumb, mobile && styles.smallThumb]} />
            </View>
          </View>
          <View style={{ gap:mobile ? 3 : 7, marginRight:mobile ? 0 : 108 }}>
            <Text style={{ fontFamily:displayFont, fontSize:mobile ? 16 : 24, color:c.text, fontWeight:'700', letterSpacing:-.5 }}>{label}</Text>
            <View style={styles.heading}>
              <Text style={{ color:c.accent, fontSize:mobile ? 12 : 14, fontWeight:'700' }}>{count}</Text>
              {!mobile && <ArrowRight size={16} color={c.accent} />}
            </View>
          </View>
        </PressableScale>;
      })}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  heading:{ flexDirection:'row', alignItems:'center', gap:7 },
  offers:{ flexDirection:'row', flexWrap:'wrap', gap:10 },
  band:{ flex:1, minHeight:122, minWidth:282, overflow:'hidden', justifyContent:'center', paddingHorizontal:18,
    paddingVertical:16, borderWidth:1, borderRadius:18 },
  small:{ minHeight:88, minWidth:138, borderRadius:13, paddingHorizontal:10, paddingTop:8, paddingBottom:24 },
  crop:{ position:'absolute', left:0, right:0, top:0, bottom:0, overflow:'hidden' },
  art:{ position:'absolute', right:0, top:0, bottom:0, flexDirection:'row', alignItems:'center' },
  smallArt:{ right:0, bottom:0, top:'auto' },
  thumb:{ width:126, height:'100%', borderTopLeftRadius:64, borderBottomLeftRadius:64 },
  smallThumb:{ width:62, height:35, borderTopLeftRadius:40, borderBottomLeftRadius:0 },
});
