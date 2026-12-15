import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { View, Text, StyleSheet, FlatList, ScrollView, useWindowDimensions } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { AlertCircle, ArrowDownUp, Check, ChevronRight, LayoutGrid, PackageOpen, ShoppingBasket, Store, SearchX, Tags } from 'lucide-react-native';
import { useThemeColors, displayFont } from '../../../src/theme/theme';
import { useAccountWorkspace } from '../../../src/components/AccountWorkspace';
import SafeImage from '../../../src/components/SafeImage';
import { getProduceImageSource } from '../../../src/utils/produceImages';
import MarketListingCard from '../../../src/components/MarketListingCard';
import SkeletonLoader from '../../../src/components/SkeletonLoader';
import { PressableScale } from '../../../src/components/PressableScale';
import { useMarketCart } from '../../../src/components/MarketCart';
import { ShopDeals } from '../../../src/components/ShopDeals';
import { ProduceSearch } from '../../../src/components/MarketNavigation';
import useInventory from '../../../src/hooks/useInventory';
import useAppStore from '../../../src/store/useAppStore';
import { dealLabels, defaultSearch, marketLayout, money, orderOptions, searchProducts } from '../../../src/utils/marketShop';
import { canOpenMarketInventory, canOpenMarketOrders } from '../../../src/utils/appNavigation';

export default function MarketScreen() {
  const router = useRouter();
  const { width, fontScale } = useWindowDimensions();
  const c = useThemeColors();
  const styles = useMemo(() => createStyles(c), [c]);
  const { listings, loading, error, subscribeToMarketListings, fetchMarketListings } = useInventory();
  const { filters, filter, items } = useMarketCart();
  const account = useAppStore(state => state.user);
  const user = useAccountWorkspace()?.account ?? account;
  const canBuy = !account || (account.role === 'customer' && user?.role === 'customer');
  const canPublish = canOpenMarketInventory(user?.role);
  const availableWidth = width / fontScale - (!canBuy && width >= 768 ? 108 : 0);
  const mobile = availableWidth < 700;
  const { sidebar, columns, compact } = marketLayout(availableWidth);
  const firstLoad = loading && !listings.length;
  const [sortOpen, setSortOpen] = useState(false);
  const list = useRef(null);
  const [now, setNow] = useState(Date.now);
  useFocusEffect(useCallback(() => {
    setNow(Date.now());
    setSortOpen(false);
    return subscribeToMarketListings();
  }, [subscribeToMarketListings]));

  useEffect(() => {
    const next = Math.min(...listings.map(item => Date.parse(item.deal_until)).filter(time => time > now));
    if (!Number.isFinite(next)) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(7 * 86400000, Math.max(1, next - Date.now() + 10)));
    return () => clearTimeout(timer);
  }, [listings, now]);
  const { categories, count, growers } = useMemo(() => {
    const groups = new Map();
    const sellers = new Map();
    const results = searchProducts(listings, { ...filters, category:'' }, now);
    for (const item of results) {
      const key = item.category.toLowerCase();
      if (!groups.has(key)) groups.set(key, { item, count:0 });
      groups.get(key).count++;
    }
    for (const item of listings) {
      if (item.farmer_id && !item.is_demo && item.farmer_name) sellers.set(item.farmer_id, item.farmer_name);
    }
    return { categories:[...groups.values()], count:results.length, growers:[...sellers] };
  }, [listings, filters, now]);
  const basket = items.reduce((summary, line) => {
    const product = listings.find(p => p.id === line.id);
    if (product && !product.is_demo) {
      summary.packs += line.quantity;
      summary.total += Math.round(product.price * 100) * line.quantity;
    }
    return summary;
  }, { packs:0, total:0 });
  const hasDemos = listings.some(item => item.is_demo);
  const products = useMemo(() => searchProducts(listings, filters, now), [listings, filters, now]);
  const filtered = filters.query.trim() || filters.category || filters.deal || filters.orderable || filters.grower;
  useEffect(() => { list.current?.scrollToOffset({ offset:0, animated:false }); }, [filters]);

  const render = useCallback(({ item }) => <View style={{ width: (100 / columns) + '%', padding: mobile ? 5 : 7 }}>
    <MarketListingCard listing={item} compact={compact} canBuy={canBuy} now={now} />
  </View>, [columns, mobile, compact, canBuy, now]);
  const option = (label, selected, onPress) => <PressableScale key={label} onPress={onPress}
    accessibilityRole="button" accessibilityState={{ selected }} style={[styles.chip, selected && styles.chosen]}>
    <Text style={[styles.option, selected && styles.selected]}>{label}</Text>
  </PressableScale>;
  const reset = () => { filter(defaultSearch); setSortOpen(false); };
  const noDeals = filters.deal === 'drops' && !products.length;
  const categoriesMenu = categories.length > 0 && (sidebar || categories.length > 1 || !!filters.category) && <>
    {[{ item:null, count }, ...categories].map(({ item, count:total }) => {
      const name = item?.category || '';
      const selected = name === filters.category;
      return <PressableScale key={name} accessibilityRole="button" accessibilityLabel={(name || 'All produce') + ', ' + total} accessibilityState={{ selected }}
        onPress={() => filter({ category:name })} style={[styles.category, !sidebar && styles.tab, selected && styles.highlight]}>
        {item ? <SafeImage source={getProduceImageSource(item.title, name, item.image_url)}
          style={sidebar ? styles.thumb : styles.smallThumb} resizeMode="cover" /> :
          <View style={sidebar ? styles.thumb : styles.smallThumb}><LayoutGrid size={sidebar ? 21 : 18} color={selected ? c.accent : c.textSecondary} /></View>}
        <Text style={[styles.option, { flexShrink:1 }, selected && styles.link]}>{name || 'All produce'}</Text>
        {sidebar && <Text style={styles.count}>{total}</Text>}
      </PressableScale>;
    })}
  </>;
  const available = hasDemos && option(mobile ? 'Orderable only' : 'Available to order', filters.orderable, () => filter({ orderable:!filters.orderable }));
  const sort = <PressableScale style={styles.chip} accessibilityRole="button"
    accessibilityLabel={'Sort produce, ' + orderOptions[filters.sort]} accessibilityState={{ expanded:sortOpen }}
    onPress={() => setSortOpen(!sortOpen)}>
    <ArrowDownUp size={16} color={filters.sort ? c.accent : c.text} />
    <Text style={styles.option}>{mobile ? 'Sort' : 'Sort by · ' + orderOptions[filters.sort]}</Text>
  </PressableScale>;
  return <View style={styles.screen}>
    {!canBuy && <View style={styles.seller}>
      <View style={{ flex:1 }}><ProduceSearch /></View>
      {canOpenMarketOrders(user?.role) && <PressableScale style={styles.chip} accessibilityRole="button" onPress={() => router.push('/orders')}>
        <Text style={styles.option}>Orders</Text></PressableScale>}
    </View>}
    <View style={styles.catalog}>
      {sidebar && <ScrollView showsVerticalScrollIndicator={false} style={styles.rail} contentContainerStyle={styles.railBody}>
        {!!categoriesMenu && <>
          <Text accessibilityRole="header" style={styles.railLabel}>Categories</Text>
          {categoriesMenu}
          <View style={styles.divider} />
        </>}
        {!!growers.length && <>
          <Text accessibilityRole="header" style={styles.railLabel}>Shop by grower</Text>
          {growers.map(([id, name]) => <PressableScale key={id} accessibilityRole="button"
            accessibilityState={{ selected:filters.grower === id }} style={[styles.grower, filters.grower === id && styles.highlight]}
            onPress={() => filter({ grower:filters.grower === id ? '' : id })}>
            <Store size={16} color={c.accent} /><Text numberOfLines={2} style={[styles.option, { flex:1 }]}>{name}</Text>
            {filters.grower === id && <Check size={16} color={c.accent} />}
          </PressableScale>)}
        </>}
        {hasDemos && <View style={styles.availability}>{available}</View>}
        {canBuy && <View style={styles.basket}>
          <PressableScale accessibilityRole="button" onPress={() => router.push('/market/cart')} style={styles.grower}>
            <ShoppingBasket size={18} color={c.accent} />
            <Text style={[styles.option,{ flex:1 }]}>Your cart</Text>
            <ChevronRight size={16} color={c.text} />
          </PressableScale>
          <Text style={[styles.sub, { paddingHorizontal:8 }]}>{basket.packs
            ? basket.packs + (basket.packs === 1 ? ' item' : ' items') + ' · ' + money(basket.total / 100)
            : items.length ? 'No orderable items' : 'Your cart is empty'}</Text>
          <Text style={styles.payment}>Cash on delivery</Text>
          {account?.role === 'customer' && <PressableScale accessibilityRole="button" style={styles.grower}
            onPress={() => router.push({ pathname:'/settings', params:{ section:'addresses' } })}>
            <Text style={styles.link}>Delivery addresses</Text>
          </PressableScale>}
        </View>}
      </ScrollView>}
      <FlatList showsVerticalScrollIndicator={false} style={{ flex:1, minWidth:0 }} ref={list} testID="produce-list" keyboardShouldPersistTaps="handled"
        key={columns} numColumns={columns} data={products} keyExtractor={item => item.id} renderItem={render}
        contentContainerStyle={[styles.grid, mobile && { paddingHorizontal:8, paddingTop:12 }]}
        ListHeaderComponent={<View style={[styles.heading, mobile && { paddingHorizontal:5, gap:5 }]}>
          <View style={styles.row}>
            <View style={{ flex:1, gap:4 }}>
              <Text accessibilityRole="header" aria-level={1} style={styles.title}>
                {filters.deal ? dealLabels[filters.deal] : filters.query.trim() ? 'Search results' : filters.category || 'Fresh produce'}
              </Text>
              <Text style={styles.sub} accessibilityLiveRegion="polite">{firstLoad ? 'Loading produce…'
                : filters.deal === 'drops' ? 'Prices lowered by growers in the last 7 days.'
                : products.length + (products.length === 1 ? ' product' : ' products') + (products.some(item => item.is_demo) ? ' · Includes previews' : ' · Cash on delivery')}</Text>
            </View>
            {!mobile && sort}
          </View>
          {!filtered && !filters.sort && !sortOpen && <ShopDeals listings={listings} now={now} mobile={!sidebar || availableWidth < 1160} />}
          {!sidebar && !!categoriesMenu && <ScrollView horizontal showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.tabs}>{categoriesMenu}</ScrollView>}
          {!sidebar && (hasDemos || mobile) && <View style={styles.filters}>{available}{mobile && sort}</View>}

          {sortOpen && <View style={styles.sort}>{orderOptions.map((label, i) =>
            <PressableScale accessibilityRole="button" key={label} accessibilityState={{ selected:filters.sort === i }}
              onPress={() => { filter({ sort:i }); setSortOpen(false); }} style={styles.sortItem}>
              <Text style={styles.option}>{label}</Text>{i === filters.sort && <Check color={c.accent} size={16} />}
            </PressableScale>)}</View>}
          {!!filtered && <View style={styles.row}>
            <Text style={[styles.sub,{ flex:1 }]}>{[filters.category, dealLabels[filters.deal], growers.find(([id]) => id === filters.grower)?.[1], filters.orderable && (mobile ? 'Orderable only' : 'Available to order'), filters.query.trim()].filter(Boolean).join(' · ')}</Text>
            <PressableScale style={styles.refresh} accessibilityRole="button" onPress={reset}><Text style={styles.link}>Clear filters</Text></PressableScale>
          </View>}
          {!filtered && !sortOpen && !filters.sort && !!products.length && <View style={styles.row}>
            <Text accessibilityRole="header" aria-level={2} style={[styles.railLabel,{ paddingLeft:0, paddingBottom:0 }]}>Shop all</Text>
            <Text style={styles.sub}>{products.filter(p => !p.is_demo).length} available to order</Text>
          </View>}
          {!!error && <View style={styles.row}><AlertCircle color={c.danger} size={20} />
            <Text accessibilityRole="alert" style={[styles.sub,{ flex:1 }]}>{error}</Text>
            <PressableScale style={styles.chip} accessibilityRole="button" onPress={() => fetchMarketListings()}><Text style={styles.link}>Try again</Text></PressableScale>
          </View>}
        </View>}
        ListEmptyComponent={firstLoad ? <SkeletonLoader height={200} radius={18} /> : error ? null :
          <View style={styles.empty}>
            {noDeals ? <Tags size={34} color={c.accent} /> : filtered ? <SearchX size={34} color={c.accent} /> : <PackageOpen size={34} color={c.accent} />}
            <Text accessibilityRole="header" style={styles.emptyTitle}>{noDeals ? 'No price drops this week' : filtered ? 'No matching produce' : 'No produce listed yet'}</Text>
            <Text style={[styles.sub, { textAlign:'center' }]}>{noDeals ? 'Browse all produce or shop by price.' : filtered ? 'Try a different produce name or grower.' : 'New listings appear here when growers publish their harvest.'}</Text>
            <View style={styles.sort}>
              {noDeals || filtered ? option(noDeals ? 'Browse all produce' : 'Clear all filters', false, reset)
                : canPublish ? option('Open inventory', false, () => router.push('/inventory')) : null}
            </View>
          </View>} />
    </View>
  </View>;
}

const createStyles = c => StyleSheet.create({
  screen:{ flex:1, backgroundColor:c.background },
  catalog:{ flex:1, width:'100%', alignSelf:'center', maxWidth:1384, flexDirection:'row' },
  grid:{ width:'100%', paddingHorizontal:22, paddingTop:22, paddingBottom:36 },
  rail:{ width:215, flexGrow:0, flexShrink:0, borderRightWidth:1, borderColor:c.border },
  railBody:{ flexGrow:1, paddingLeft:22, paddingRight:12, paddingTop:26, paddingBottom:22, gap:5 },
  count:{ marginLeft:'auto', fontSize:12, color:c.textSecondary, fontVariant:['tabular-nums'] },
  grower:{ flexDirection:'row', alignItems:'center', minHeight:54, gap:8, paddingHorizontal:8, borderRadius:12 },
  basket:{ marginTop:'auto', paddingTop:10, borderTopWidth:1, borderColor:c.border },
  availability:{ paddingHorizontal:8, marginTop:6, marginBottom:16, alignItems:'flex-start' },
  payment:{ fontSize:12, paddingHorizontal:8, paddingTop:5, color:c.textSecondary },
  railLabel:{ color:c.text, fontSize:16, fontWeight:'700', paddingLeft:4, paddingBottom:4 },
  category:{ minHeight:54, padding:8, flexDirection:'row', gap:7, alignItems:'center', borderRadius:13 },
  highlight:{ backgroundColor:c.activeTint },
  thumb:{ width:38, height:38, borderRadius:12, alignItems:'center', justifyContent:'center' },
  smallThumb:{ width:28, height:28, borderRadius:10, alignItems:'center', justifyContent:'center' },
  tab:{ minHeight:44, paddingHorizontal:9, gap:6, maxWidth:220 },
  tabs:{ gap:4, paddingVertical:2 },
  divider:{ height:1, backgroundColor:c.border, marginVertical:14 },
  seller:{ width:'100%', maxWidth:1384, alignSelf:'center', paddingHorizontal:18, paddingVertical:12, flexDirection:'row', gap:10 },
  heading:{ paddingHorizontal:7, paddingBottom:10, gap:8 },
  row:{ flexDirection:'row', alignItems:'center', justifyContent:'space-between', gap:10 },
  title:{ fontFamily:displayFont, fontSize:30, fontWeight:'700', color:c.text, letterSpacing:-1.3 },
  sub:{ fontSize:14, color:c.textSecondary, lineHeight:20 },
  refresh:{ minHeight:44, minWidth:44, alignItems:'center', justifyContent:'center' },
  filters:{ flexGrow:1, flexShrink:1, flexWrap:'wrap', flexDirection:'row', gap:6, paddingVertical:4, paddingHorizontal:0 },
  chip:{ minHeight:44, paddingHorizontal:8, gap:5, flexDirection:'row', alignItems:'center', justifyContent:'center', backgroundColor:'transparent', borderWidth:1, borderColor:c.border, borderRadius:22 },
  chosen:{ backgroundColor:c.action, borderColor:c.action },
  option:{ color:c.text, fontWeight:'600', fontSize:14 },
  selected:{ color:c.actionText },
  link:{ color:c.accent, fontSize:14, fontWeight:'700' },
  sort:{ flexDirection:'row', flexWrap:'wrap', justifyContent:'center', gap:8 },
  sortItem:{ minHeight:44, paddingHorizontal:14, gap:6, alignItems:'center', justifyContent:'center', flexDirection:'row', borderRadius:12, backgroundColor:c.activeTint },
  empty:{ padding:28, marginTop:16, alignItems:'center', gap:14 },
  emptyTitle:{ fontSize:22, fontWeight:'700', color:c.text, textAlign:'center' },
});
