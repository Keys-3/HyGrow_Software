import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { ArrowRight, Tags } from 'lucide-react-native';
import { displayFont, useThemeColors } from '../theme/theme';
import { dealLabels, searchProducts, type Product } from '../utils/marketShop';
import { marketThumbnail } from '../utils/marketThumbnail';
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
  return <View role="region" aria-label="Deals" style={{ gap:6, paddingBottom:2 }}>
    <View style={styles.heading}>
      <Tags size={14} color={c.accent} />
      <Text accessibilityRole="header" aria-level={2} style={{ color:c.text, fontSize:16, fontWeight:'700' }}>Deals</Text>
    </View>
    <View style={styles.offers}>
      {groups.map(({ deal, products },i) => {
        const count = products.length + (products.length === 1 ? ' product' : ' products');
        const label = dealLabels[deal];
        const product = products[0];
        const backgroundColor = i === 0 ? (c.isDarkMode ? '#292929' : '#F5DFC0') : 'transparent';
        return <PressableScale key={deal} accessibilityRole="button" accessibilityLabel={label + ', ' + count}
          testID={'shop-deal-' + deal} onPress={() => filter({ deal })}
          style={[styles.band, { backgroundColor, borderColor:c.border }, mobile && styles.small]}>
          <View pointerEvents="none" style={styles.crop}>
            <View style={styles.art}>
              {!mobile && groups.length < 3 && <BotanicalSprig width={68} mirror />}
              <SafeImage source={marketThumbnail(product.title, product.category, product.image_url)}
                resizeMode="cover" style={[styles.thumb, mobile && styles.smallThumb]} />
            </View>
          </View>
          <View style={{ gap:mobile ? 3 : 7, marginRight:mobile ? 37 : 98 }}>
            <Text style={{ fontFamily:displayFont, fontSize:mobile ? 16 : 22, color:c.text, fontWeight:'700', letterSpacing:-.5 }}>{label}</Text>
            <View style={styles.heading}>
              <Text style={{ color:c.accent, fontSize:14, fontWeight:'700' }}>{count}</Text>
              {!mobile && <ArrowRight size={16} color={c.accent} />}
            </View>
          </View>
        </PressableScale>;
      })}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  heading:{ flexDirection:'row', alignItems:'center', gap:5 },
  offers:{ flexDirection:'row', flexWrap:'wrap', gap:10 },
  band:{ flex:1, minHeight:90, minWidth:282, overflow:'hidden', justifyContent:'center', paddingHorizontal:18,
    paddingVertical:10, borderWidth:1, borderRadius:18 },
  small:{ minHeight:66, minWidth:130, borderRadius:13, paddingHorizontal:9, paddingVertical:8 },
  crop:{ position:'absolute', left:0, right:0, top:0, bottom:0, overflow:'hidden' },
  art:{ position:'absolute', right:0, top:0, bottom:0, flexDirection:'row', alignItems:'center' },
  thumb:{ width:98, height:'100%', borderTopLeftRadius:64, borderBottomLeftRadius:64 },
  smallThumb:{ width:47, borderTopLeftRadius:36, borderBottomLeftRadius:36 },
});
