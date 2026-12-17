import { memo, useMemo } from 'react';
import { Link } from 'expo-router';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { Minus, Plus, Store, Trash2 } from 'lucide-react-native';
import SafeImage from './SafeImage';
import { PressableScale } from './PressableScale';
import { useMarketCart } from './MarketCart';
import { useThemeColors } from '../theme/theme';
import { money, priorPrice, packSize } from '../utils/marketShop';
import { marketThumbnail } from '../utils/marketThumbnail';

export function QuantityControl({ listing, full = false, compact = false }) {
  const c = useThemeColors();
  const { items, ready, updating, add, setQuantity } = useMarketCart();
  const { id, title } = listing;
  const stock = Math.min(10000, listing.stock);
  const quantity = items.find(item => item.id === id)?.quantity ?? 0;
  const styles = useMemo(() => createStyles(c), [c]);
  const MinusIcon = quantity === 1 ? Trash2 : Minus;
  if (!quantity) return <PressableScale accessibilityRole="button" accessibilityLabel={'Add ' + title + ' to cart'}
    disabled={!ready || updating || !stock} onPress={() => add(listing)} style={[styles.add, compact && { paddingHorizontal:8 }, full && styles.full]}>
    <Plus size={17} color={c.accent} /><Text style={styles.addLabel}>Add to cart</Text>
  </PressableScale>;
  return <View style={[styles.adjust, full && styles.full]}>
    <PressableScale accessibilityRole="button" accessibilityLabel={(quantity === 1 ? 'Remove ' : 'Decrease quantity of ') + title}
      disabled={updating} style={styles.icon} onPress={() => setQuantity(id, quantity - 1)}><MinusIcon color={c.accent} size={17} /></PressableScale>
    <Text accessibilityLiveRegion="polite" style={styles.number}>{quantity}</Text>
    <PressableScale accessibilityRole="button" accessibilityLabel={'Increase quantity of ' + title}
      disabled={updating || quantity >= stock} style={styles.icon} onPress={() => setQuantity(id, quantity + 1)}>
      <Plus color={quantity >= stock ? c.borderStrong : c.accent} size={18} />
    </PressableScale>
  </View>;
}

function MarketListingCard({ listing, canBuy, compact, spacious, now }) {
  const c = useThemeColors();
  const styles = useMemo(() => createStyles(c), [c]);
  const previous = priorPrice(listing, now);
  const unit = packSize(listing.unit);
  const price = money(listing.price);
  return <View style={[styles.card, compact && { padding:7, borderRadius:17 }, spacious && styles.spacious]} {...(Platform.OS === 'web' && { dataSet: { hygrowPanel:'true', productCard:'true' } })}>
    <Link href={{ pathname:'/market/[listingId]', params:{ listingId:listing.id } }} asChild>
      <PressableScale accessibilityRole="link" accessibilityLabel={`View ${listing.title}, ${price} per ${unit}${listing.is_demo ? ', preview only' : ''}`} style={styles.detail}>
        <View style={styles.image}>
          <SafeImage source={marketThumbnail(listing.title, listing.category, listing.image_url)}
            style={styles.cover} resizeMode="cover" />
          {(listing.is_demo || !!previous || listing.stock <= 3) && <View style={styles.tag}><Text style={styles.tagText}>
            {listing.is_demo ? 'Preview' : previous ? 'Save ' + money(previous - listing.price) : 'Only ' + listing.stock + ' left'}
          </Text></View>}
        </View>
        <View style={styles.body}>
          <Text style={styles.title} numberOfLines={2}>{listing.title}</Text>
          {!compact && <Text style={styles.pack}>{unit}</Text>}
          <View style={styles.grower}>
            <Store size={13} color={c.textMuted} />
            <Text style={styles.farm} numberOfLines={1}>{listing.farmer_name || 'Local grower'}</Text>
          </View>
        </View>
      </PressableScale>
    </Link>
    <View style={[styles.footer, compact && styles.compact, spacious && styles.spaciousFooter]}>
      <View style={compact ? styles.compactPrice : styles.priceGroup}>
        <View style={styles.priceGroup}>
          {!!previous && <Text style={styles.was}>{money(previous)}</Text>}
          <Text style={styles.price}>{price}</Text>
        </View>
        {compact && <Text style={styles.pack}>{unit}</Text>}
      </View>
      {canBuy && <QuantityControl listing={listing} compact={compact} full />}
      {canBuy && !listing.is_demo && listing.stock > 0 && <Link
        href={{ pathname: '/market/[listingId]', params: { listingId: listing.id, checkout: 'buy' } }} asChild>
        <PressableScale accessibilityRole="link" accessibilityLabel={'Buy ' + listing.title + ' now'} style={styles.buyNow}>
          <Text style={styles.buyNowLabel}>Buy now</Text>
        </PressableScale>
      </Link>}
    </View>
  </View>;
}
export default memo(MarketListingCard);

const createStyles = c => StyleSheet.create({
  card:{ flex:1, width:'100%', maxWidth:304, alignSelf:'center', padding:10, borderWidth:1, borderColor:c.border, backgroundColor:c.surface, borderRadius:19, overflow:'hidden' },
  spacious:{ maxWidth:420, padding:14, borderRadius:19 },
  detail:{ flexGrow:1 },
  cover:{ width:'100%', height:'100%', position:'absolute' },
  image:{ width:'100%', aspectRatio:1.32, borderRadius:8, overflow:'hidden', backgroundColor:c.surfaceLight },
  tag:{ position:'absolute', left:6, top:6, paddingHorizontal:8, paddingVertical:4, borderRadius:6, backgroundColor:c.surface },
  tagText:{ fontSize:12, fontWeight:'800', color:c.accent },
  body:{ paddingHorizontal:3, paddingTop:10, gap:3 },
  title:{ color:c.text, fontSize:16, lineHeight:21, fontWeight:'700', letterSpacing:-.3 },
  pack:{ fontSize:14, lineHeight:19, color:c.textSecondary, fontWeight:'600' },
  grower:{ flexDirection:'row', gap:6, alignItems:'center' },
  farm:{ color:c.textSecondary, fontSize:12, flexShrink:1 },
  footer:{ flexDirection:'row', alignItems:'center', flexWrap:'wrap', gap:5, justifyContent:'space-between', paddingHorizontal:2, paddingTop:10 },
  spaciousFooter:{ gap:10, paddingTop:14 },
  compact:{ flexDirection:'column', flexWrap:'nowrap', alignItems:'stretch', paddingHorizontal:0, paddingTop:6 },
  compactPrice:{ flexDirection:'row', flexWrap:'wrap', justifyContent:'space-between', alignItems:'center', gap:4, paddingHorizontal:3 },
  priceGroup:{ minWidth:0, flexShrink:1 },
  price:{ fontSize:18, fontVariant:['tabular-nums'], fontWeight:'800', color:c.text },
  was:{ fontSize:14, color:c.textMuted, textDecorationLine:'line-through' },
  add:{ minHeight:44, minWidth:58, flexDirection:'row', alignItems:'center', justifyContent:'center', gap:5, backgroundColor:c.activeTint, borderWidth:1, borderColor:c.accent, paddingHorizontal:13, borderRadius:11 },
  addLabel:{ color:c.accent, fontWeight:'700', fontSize:14 },
  buyNow:{ width:'100%', minHeight:44, alignItems:'center', justifyContent:'center', borderRadius:11, backgroundColor:c.action, paddingHorizontal:8 },
  buyNowLabel:{ color:c.actionText, fontWeight:'700', fontSize:14, textAlign:'center' },
  adjust:{ flexDirection:'row', alignItems:'center', justifyContent:'space-between', backgroundColor:c.activeTint, borderRadius:12 },
  full:{ width:'100%' },
  number:{ fontWeight:'800', color:c.text, minWidth:20, textAlign:'center' },
  icon:{ width:44, height:44, alignItems:'center', justifyContent:'center' },
});
