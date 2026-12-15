import { useCallback, useMemo } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import { ChevronRight, ShoppingBasket, Trash2 } from 'lucide-react-native';
import { ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { PressableScale } from '../../../src/components/PressableScale';
import { useMarketCart } from '../../../src/components/MarketCart';
import { QuantityControl } from '../../../src/components/MarketListingCard';
import SafeImage from '../../../src/components/SafeImage';
import useInventory from '../../../src/hooks/useInventory';
import useAppStore from '../../../src/store/useAppStore';
import { displayFont, useThemeColors } from '../../../src/theme/theme';
import { money, unitName } from '../../../src/utils/marketShop';
import { getProduceImageSource } from '../../../src/utils/produceImages';

export default function MarketCartScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { items, remove, ready } = useMarketCart();
  const { listings, error, loading, subscribeToMarketListings, fetchMarketListings } = useInventory();
  const signedIn = useAppStore(state => state.isAuthenticated);
  const { width, fontScale } = useWindowDimensions();
  const compact = width / fontScale < 740;
  useFocusEffect(useCallback(() => subscribeToMarketListings(), [subscribeToMarketListings]));
  const lines = items.map(item => ({ ...item, product: listings.find(p => p.id === item.id) }));
  const orderable = lines.filter(line => line.product && !line.product.is_demo);
  const total = orderable.reduce((sum, line) => sum + Math.round((line.product?.price ?? 0) * 100) * line.quantity, 0) / 100;
  const complete = orderable.length > 0 && orderable.every(line => line.product && line.quantity <= line.product.stock);
  const signIn = () => router.push({ pathname:'/login', params:{ shopping:'cart' } });

  return <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={[styles.content, compact && { padding:16 }]}>
    <Text accessibilityRole="header" aria-level={1} style={styles.heading}>Your cart</Text>
    {!ready || (items.length > 0 && loading) ? <Text style={styles.copy}>Checking availability…</Text>
      : !items.length ? <View style={styles.empty}>
        <ShoppingBasket size={40} color={colors.accent} />
        <Text style={styles.name}>Your cart is empty</Text>
        <Text style={styles.copy}>Add produce to review prices and quantities here.</Text>
        <PressableScale accessibilityRole="button" style={styles.action} onPress={() => router.navigate('/market')}>
          <Text style={styles.actionLabel}>Shop produce</Text>
        </PressableScale>
      </View> : error ? <View style={styles.empty}>
        <Text accessibilityRole="alert" style={styles.copy}>{error}</Text>
        <PressableScale accessibilityRole="button" style={styles.action} onPress={() => fetchMarketListings()}><Text style={styles.actionLabel}>Try again</Text></PressableScale>
      </View> : <>
        {orderable.length > 0 && <Text style={styles.copy}>{orderable.length > 1 ? 'Check out each product separately. ' : ''}Pay cash on delivery.</Text>}
        {lines.some(line => line.product?.is_demo) && <Text style={styles.copy}>Preview items aren’t included in your total or checkout.</Text>}
        {lines.map(({ id, title, quantity, product }) => <View key={id} style={styles.line}>
          <View style={styles.row}>
            {!!product && <SafeImage source={getProduceImageSource(product.title, product.category, product.image_url)} style={styles.thumb} />}
            <View style={{ flex:1, gap:5 }}>
              <Text style={styles.name}>{product?.title ?? title}</Text>
              <Text style={styles.copy}>{product?.is_demo ? 'Preview only' : product ? product.farmer_name : 'No longer available'}</Text>
              {!!product && <Text style={styles.copy}>{money(product.price)} / {unitName(product.unit)}</Text>}
            </View>
            <PressableScale accessibilityRole="button" accessibilityLabel={'Remove ' + title + ' from cart'} style={styles.remove}
              onPress={() => remove(id)}><Trash2 size={18} color={colors.textSecondary} /></PressableScale>
          </View>
          {!!product && <>
            {quantity > product.stock && <Text accessibilityRole="alert" style={{ color:colors.danger }}>Only {product.stock} available. Reduce the quantity to continue.</Text>}
            <View style={[styles.row, { flexWrap:'wrap' }]}>
              <QuantityControl listing={product} />
              <Text style={[styles.name,{ flexGrow:1, textAlign:'right' }]}>{money(product.price * quantity)}</Text>
              {signedIn && !product.is_demo && <PressableScale accessibilityRole="button" accessibilityLabel={'Checkout ' + title}
                style={[styles.action, compact && { width:'100%' }, quantity > product.stock && { opacity:0.6 }]} disabled={quantity > product.stock}
                onPress={() => router.push({ pathname:'/market/[listingId]', params:{ listingId:id, checkout:'cart' } })}>
                <Text style={styles.actionLabel}>Checkout</Text><ChevronRight size={18} color={colors.actionText} />
              </PressableScale>}
            </View>
          </>}
        </View>)}
        {complete && <View style={styles.row}>
          <Text style={[styles.name,{ flex:1 }]}>Cart total</Text>
          <Text style={styles.name} accessibilityLiveRegion="polite">{money(total)}</Text>
        </View>}
        {!signedIn && orderable.length > 0 && <PressableScale accessibilityRole="button" onPress={signIn} style={styles.action}>
          <Text style={styles.actionLabel}>Sign in to check out</Text>
        </PressableScale>}
        <PressableScale accessibilityRole="button" style={styles.link} onPress={() => router.navigate('/market')}>
          <Text style={{ color:colors.accent, fontWeight:'700' }}>Continue shopping</Text>
        </PressableScale>
      </>}
  </ScrollView>;
}

const createStyles = (colors: ReturnType<typeof useThemeColors>) => StyleSheet.create({
  content:{ width:'100%', maxWidth:860, alignSelf:'center', padding:32, gap:16 },
  heading:{ fontFamily:displayFont, fontSize:36, color:colors.text, letterSpacing:-1, fontWeight:'700' },
  empty:{ padding:24, gap:16, alignItems:'center' },
  copy:{ color:colors.textSecondary, fontSize:15, lineHeight:22 },
  line:{ borderWidth:1, borderColor:colors.border, backgroundColor:colors.surface, padding:16, borderRadius:18, gap:18 },
  row:{ flexDirection:'row', alignItems:'center', gap:12 },
  thumb:{ width:76, height:76, borderRadius:12 },
  name:{ color:colors.text, fontSize:19, fontWeight:'700', fontVariant:['tabular-nums'] },
  remove:{ width:44, height:44, alignItems:'center', justifyContent:'center' },
  action:{ minHeight:46, borderRadius:12, paddingHorizontal:20, backgroundColor:colors.action, flexDirection:'row', alignItems:'center', justifyContent:'center', gap:5 },
  actionLabel:{ fontSize:15, fontWeight:'700', color:colors.actionText },
  link:{ minHeight:44, alignItems:'center', justifyContent:'center' },
});
