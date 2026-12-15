import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { View, Text, StyleSheet, FlatList, ScrollView, RefreshControl, useWindowDimensions } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { AlertCircle, ArrowDownUp, Check, LayoutGrid, PackageOpen, RefreshCw, SearchX, Tags } from 'lucide-react-native';
import { useThemeColors, displayFont } from '../../../src/theme/theme';
import { useAccountWorkspace } from '../../../src/components/AccountWorkspace';
import SafeImage from '../../../src/components/SafeImage';
import { getProduceImageSource } from '../../../src/utils/produceImages';
import MarketListingCard from '../../../src/components/MarketListingCard';
import SkeletonLoader from '../../../src/components/SkeletonLoader';
import { PressableScale } from '../../../src/components/PressableScale';
import { useMarketCart } from '../../../src/components/MarketCart';
import { ProduceSearch } from '../../../src/components/MarketNavigation';
import useInventory from '../../../src/hooks/useInventory';
import useAppStore from '../../../src/store/useAppStore';
import { defaultSearch, marketLayout, orderOptions, priorPrice, searchProducts } from '../../../src/utils/marketShop';
import { canOpenMarketInventory, canOpenMarketOrders } from '../../../src/utils/appNavigation';

export default function MarketScreen() {
  const router = useRouter();
  const { width, fontScale } = useWindowDimensions();
  const c = useThemeColors();
  const styles = useMemo(() => createStyles(c), [c]);
  const { listings, loading, error, subscribeToMarketListings, fetchMarketListings } = useInventory();
  const { filters, filter } = useMarketCart();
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
  const categories = useMemo(() => {
    const groups = new Map();
    for (const item of listings) {
      if (filters.deals && !priorPrice(item, now)) continue;
      const key = item.category.toLowerCase();
      if (!groups.has(key)) groups.set(key, item);
    }
    return [...groups.values()];
  }, [listings, filters.deals, now]);
  const hasDemos = listings.some(item => item.is_demo);
  const products = useMemo(() => searchProducts(listings, filters, now), [listings, filters, now]);
  const filtered = filters.query.trim() || filters.category || filters.budget || filters.orderable;
  useEffect(() => { list.current?.scrollToOffset({ offset:0, animated:false }); }, [filters]);

  const render = useCallback(({ item }) => <View style={{ width: (100 / columns) + '%', padding: mobile ? 5 : 7 }}>
    <MarketListingCard listing={item} compact={compact} canBuy={canBuy} now={now} />
  </View>, [columns, mobile, compact, canBuy, now]);
  const option = (label, selected, onPress) => <PressableScale key={label} onPress={onPress}
    accessibilityRole="button" accessibilityState={{ selected }} style={[styles.chip, selected && styles.chosen]}>
    <Text style={[styles.option, selected && styles.selected]}>{label}</Text>
  </PressableScale>;
  const reset = () => { filter(defaultSearch); setSortOpen(false); };
  const noDeals = filters.deals && !filtered;
  const categoriesMenu = listings.length > 0 && categories.length > 1 && <>
    {[null, ...categories].map(item => {
      const name = item?.category || '';
      const selected = name === filters.category;
      return <PressableScale key={name} accessibilityRole="button" accessibilityState={{ selected }}
        onPress={() => filter({ category:name })} style={[styles.category, !sidebar && styles.tab, selected && styles.highlight]}>
        {item ? <SafeImage source={getProduceImageSource(item.title, name, item.image_url)}
          style={sidebar ? styles.thumb : styles.smallThumb} resizeMode="cover" /> :
          <View style={sidebar ? styles.thumb : styles.smallThumb}><LayoutGrid size={sidebar ? 21 : 18} color={selected ? c.accent : c.textSecondary} /></View>}
        <Text style={[styles.option, { flexShrink:1 }, selected && styles.link]}>{name || 'All produce'}</Text>
      </PressableScale>;
    })}
  </>;
  const budget = option('Under ₹100', filters.budget, () => filter({ budget:!filters.budget }));
  const available = hasDemos && !filters.deals && option(mobile ? 'Hide demos' : 'Available to order', filters.orderable, () => filter({ orderable:!filters.orderable }));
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
      {sidebar && <ScrollView style={styles.rail} contentContainerStyle={styles.railBody}>
        {!!categoriesMenu && <>
          <Text accessibilityRole="header" style={styles.railLabel}>Categories</Text>
          {categoriesMenu}
          <View style={styles.divider} />
        </>}
        <Text accessibilityRole="header" style={styles.railLabel}>Filters</Text>
        <View style={[styles.filters, { paddingLeft:8 }]}>{available}{budget}</View>
      </ScrollView>}
      <FlatList style={{ flex:1, minWidth:0 }} ref={list} testID="produce-list" keyboardShouldPersistTaps="handled"
        key={columns} numColumns={columns} data={products} keyExtractor={item => item.id} renderItem={render}
        refreshControl={<RefreshControl refreshing={loading && !!listings.length} onRefresh={fetchMarketListings} tintColor={c.accent} />}
        contentContainerStyle={[styles.grid, mobile && { paddingHorizontal:8, paddingTop:12 }]}
        ListHeaderComponent={<View style={[styles.heading, mobile && { paddingHorizontal:5, gap:5 }]}>
          <View style={styles.row}>
            <View style={{ flex:1, gap:4 }}>
              <Text accessibilityRole="header" aria-level={1} style={styles.title}>
                {filters.deals ? 'Price drops' : filters.query.trim() ? 'Search results' : filters.category || 'Fresh produce'}
              </Text>
              <Text style={styles.sub} accessibilityLiveRegion="polite">{firstLoad ? 'Loading produce…'
                : filters.deals ? 'Prices lowered by growers in the last 7 days.'
                : products.length + (products.length === 1 ? ' product' : ' products') + (products.some(item => item.is_demo) ? ' · Demos are preview only' : ' · Cash on delivery')}</Text>
            </View>
            {!mobile && sort}
            <PressableScale onPress={fetchMarketListings} accessibilityLabel="Refresh listings" accessibilityRole="button"
              disabled={loading} style={styles.refresh}><RefreshCw size={17} color={c.textSecondary} /></PressableScale>
          </View>
          {!sidebar && !!categoriesMenu && <ScrollView horizontal showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.tabs}>{categoriesMenu}</ScrollView>}
          {!sidebar && <View style={styles.filters}>{budget}{available}{mobile && sort}</View>}
          {sortOpen && <View style={styles.sort}>{orderOptions.map((label, i) =>
            <PressableScale accessibilityRole="button" key={label} accessibilityState={{ selected:filters.sort === i }}
              onPress={() => { filter({ sort:i }); setSortOpen(false); }} style={styles.sortItem}>
              <Text style={styles.option}>{label}</Text>{i === filters.sort && <Check color={c.accent} size={16} />}
            </PressableScale>)}</View>}
          {!!filtered && <View style={styles.row}>
            <Text style={[styles.sub,{ flex:1 }]}>{[filters.category, filters.budget && 'Under ₹100', filters.orderable && (mobile ? 'Hide demos' : 'Available to order'), filters.query.trim()].filter(Boolean).join(' · ')}</Text>
            <PressableScale style={styles.refresh} accessibilityRole="button" onPress={reset}><Text style={styles.link}>Clear filters</Text></PressableScale>
          </View>}
          {!!error && <View style={styles.row}><AlertCircle color={c.danger} size={20} />
            <Text accessibilityRole="alert" style={[styles.sub,{ flex:1 }]}>{error}</Text>
            <PressableScale style={styles.chip} accessibilityRole="button" onPress={fetchMarketListings}><Text style={styles.link}>Try again</Text></PressableScale>
          </View>}
        </View>}
        ListEmptyComponent={firstLoad ? <SkeletonLoader height={200} radius={18} /> : error ? null :
          <View style={styles.empty}>
            {noDeals ? <Tags size={34} color={c.accent} /> : filtered ? <SearchX size={34} color={c.accent} /> : <PackageOpen size={34} color={c.accent} />}
            <Text accessibilityRole="header" style={styles.emptyTitle}>{noDeals ? 'No price drops this week' : filtered ? 'No matching produce' : 'No produce listed yet'}</Text>
            <Text style={[styles.sub, { textAlign:'center' }]}>{noDeals ? 'Browse all produce or shop by price.' : filtered ? 'Try a different produce name or grower.' : 'New listings appear here when growers publish their harvest.'}</Text>
            <View style={styles.sort}>
              {noDeals && listings.some(item => item.price < 100) && option('Shop under ₹100', true, () => filter({ ...defaultSearch, budget:true }))}
              {noDeals || filtered ? option(noDeals ? 'Browse all produce' : 'Clear all filters', false, reset)
                : canPublish ? option('Open inventory', false, () => router.push('/inventory')) : option('Refresh listings', false, fetchMarketListings)}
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
  railBody:{ paddingLeft:24, paddingRight:16, paddingVertical:28, gap:6 },
  railLabel:{ color:c.text, fontSize:16, fontWeight:'700', paddingLeft:8, paddingBottom:8 },
  category:{ minHeight:54, padding:8, flexDirection:'row', gap:10, alignItems:'center', borderRadius:13 },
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
