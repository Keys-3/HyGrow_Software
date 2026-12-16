import { useMemo, useEffect, useRef } from 'react';
import { usePathname } from 'expo-router';
import { Animated, Platform, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { CircleUserRound, Moon, Package, Search, ShoppingBasket, Store, Sun, X } from 'lucide-react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { BrandIcon } from './BrandIcon';
import { PressableScale } from './PressableScale';
import { useMarketCart } from './MarketCart';
import { useThemeSwitch } from './transitions/ThemeTransition';
import { useNavigationTransition } from './transitions/ScreenTransitionProvider';
import { displayFont, useThemeColors } from '../theme/theme';
import { catalogWidth, defaultSearch } from '../utils/marketShop';

type Colors = ReturnType<typeof useThemeColors>;

export function ProduceSearch() {
  const colors = useThemeColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { filters, filter } = useMarketCart();
  const inShop = usePathname() === '/market';
  const navigate = useNavigationTransition();
  const submit = () => {
    // A search from another page starts across the full catalog.
    filter({ ...(inShop ? {} : defaultSearch), query: filters.query.trim() });
    navigate('/market', 'Shop', 'sidebar');
  };
  return <View style={styles.search} testID="produce-search">
    <PressableScale accessibilityRole="button" accessibilityLabel="Search shop" onPress={submit} style={styles.icon}>
      <Search size={19} color={colors.textSecondary} />
    </PressableScale>
    <TextInput style={styles.input} value={filters.query} onChangeText={query => filter({ query })}
      accessibilityLabel="Search produce or grower" placeholder="Search produce or grower…" placeholderTextColor={colors.textMuted}
      returnKeyType="search" onSubmitEditing={submit} autoCorrect={false} autoCapitalize="none" />
    {!!filters.query && <PressableScale accessibilityRole="button" accessibilityLabel="Clear search"
      style={styles.icon} onPress={() => filter({ query: '' })}><X size={18} color={colors.text} /></PressableScale>}
  </View>;
}

export function MarketNavigation({ bottom = false, signedIn }: { bottom?: boolean; signedIn: boolean }) {
  const colors = useThemeColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const pathname = usePathname();
  const navigate = useNavigationTransition();
  const theme = useThemeSwitch();
  const { width, fontScale } = useWindowDimensions();
  const compact = width / fontScale < 940;
  const { items, filter } = useMarketCart();
  const count = items.reduce((n, item) => n + item.quantity, 0);
  const pulse = useRef(new Animated.Value(1)).current;
  const lastCount = useRef(count);
  const reduced = useReducedMotion();
  useEffect(() => {
    const added = count > lastCount.current;
    lastCount.current = count;
    if (!added || reduced || bottom !== compact) return;
    const motion = Animated.sequence([
      Animated.timing(pulse, { toValue:1.16, duration:95, useNativeDriver:true }),
      Animated.timing(pulse, { toValue:1, duration:145, useNativeDriver:true }),
    ]);
    motion.start();
    return () => { motion.stop(); pulse.setValue(1); };
  }, [count, pulse, reduced, compact, bottom]);
  if (bottom && !compact) return null;
  const openShop = () => {
    filter(defaultSearch);
    navigate('/market', 'Shop', 'sidebar');
  };
  const tab = pathname === '/market/cart' ? 'cart' : pathname.startsWith('/orders') ? 'orders'
    : pathname === '/settings' || pathname === '/market/profile' ? 'account' : 'shop';
  const destinations = [
    { key:'shop', label:'Shop', Icon: Store, href:'/market' },
    { key:'orders', label:'Orders', Icon: Package, href:'/orders' },
    { key:'cart', label:'Cart', Icon: ShoppingBasket, href:'/market/cart' },
    { key:'account', label:'Profile', Icon: CircleUserRound, href: signedIn ? '/settings' : '/market/profile' },
  ];
  const nav = <View accessibilityRole="navigation" aria-label="Shopping" style={[styles.nav, compact && styles.navMobile]}>
    {destinations.map(({ key, href, label, Icon }) => {
      const selected = tab === key;
      const cart = key === 'cart';
      const profile = key === 'account';
      const ink = cart && !compact ? colors.actionText : selected ? colors.accent : colors.text;
      const open = key === 'shop' ? openShop : () => navigate(href, label, 'sidebar');
      return <PressableScale key={key} testID={'store-' + key} accessibilityRole="button"
        accessibilityState={{ selected }} accessibilityLabel={cart ? 'Cart, ' + count + (count === 1 ? ' item' : ' items') : label} onPress={open}
        style={[styles.navLink, compact && styles.navItem, cart && !compact && styles.cart, profile && !compact && styles.icon, selected && (!cart || compact) && styles.active]}>
        <Animated.View style={cart && { transform:[{ scale:pulse }] }}>
          <Icon color={ink} size={profile ? 24 : compact ? 21 : 18} />
          {cart && compact && count > 0 && <Text style={styles.count}>{count > 99 ? '99+' : count}</Text>}
        </Animated.View>
        {(!profile || compact) && <Text accessibilityLiveRegion={cart ? "polite" : undefined} style={{ color: ink, fontSize: compact ? 12 : 14, fontWeight: selected || cart ? '800' : '600' }}>
          {label}{cart && !compact && count > 0 ? ' · ' + count : ''}
        </Text>}
      </PressableScale>;
    })}
  </View>;
  if (bottom) return nav;
  const inline = !compact && width / fontScale >= 1120;
  return <View style={styles.top} testID="store-header">
    <View style={[styles.inner, compact && styles.small]}>
      <View style={[styles.row, compact && { minHeight: 44 }]}>
        <PressableScale accessibilityRole="link" accessibilityLabel="HyGrow Market" style={styles.brand}
          {...(Platform.OS === 'web' && { href: '/market' })}
          onPress={event => {
            if (Platform.OS === 'web') {
              const { altKey, ctrlKey, metaKey, shiftKey, button } = event as unknown as MouseEvent;
              if (altKey || ctrlKey || metaKey || shiftKey || button > 0) return;
              event.preventDefault();
            }
            openShop();
          }}>
          <BrandIcon size={compact ? 30 : 36} />
          <Text style={[styles.logo, compact && { fontSize: 20 }]}>HyGrow <Text style={{ color: colors.accent }}>Market</Text></Text>
        </PressableScale>
        <View style={styles.fill}>{inline && <ProduceSearch />}</View>
        {!compact && nav}
        <PressableScale style={styles.icon} onPress={theme} accessibilityRole="button"
          accessibilityLabel={'Switch to ' + (colors.isDarkMode ? 'light' : 'dark') + ' theme'}>
          {colors.isDarkMode ? <Sun size={19} color={colors.text} /> : <Moon size={19} color={colors.text} />}
        </PressableScale>
      </View>
      {!inline && <View style={styles.searchRow}><ProduceSearch /></View>}
    </View>
  </View>;
}

const createStyles = (c: Colors) => StyleSheet.create({
  top: { backgroundColor:c.surface, borderBottomWidth:1, borderColor:c.border },
  inner: { width:'100%', maxWidth:catalogWidth, alignSelf:'center', paddingHorizontal:32, paddingVertical:10 },
  row: { flexDirection:'row', alignItems:'center', gap:14 },
  small: { paddingHorizontal:16, paddingVertical:6 },
  brand: { minHeight:44, flexDirection:'row', gap:8, alignItems:'center' },
  logo: { color:c.text, fontFamily:displayFont, fontSize:24, fontWeight:'700', letterSpacing:-.9, flexShrink:1 },
  fill: { flex:1, minWidth:0, alignItems:'center' },
  searchRow: { paddingVertical:6 },
  search: { width:'100%', flexDirection:'row', alignItems:'center', minHeight:46, paddingHorizontal:4,
    borderRadius:24, borderWidth:1, borderColor:c.border, backgroundColor:c.background },
  input: { flex:1, minWidth:0, minHeight:44, padding:0, fontSize:16, color:c.text },
  icon: { width:44, height:44, alignItems:'center', justifyContent:'center' },
  nav: { flexDirection:'row', alignItems:'stretch', gap:4 },
  navMobile: { gap:0, backgroundColor:c.surface, borderTopWidth:1, borderColor:c.border, paddingTop:2 },
  navLink: { flexDirection:'row', alignItems:'center', justifyContent:'center', minHeight:44, paddingHorizontal:10, gap:6,
    borderBottomWidth:2, borderColor:'transparent' },
  navItem: { flexDirection:'column', flex:1, minHeight:60, paddingVertical:6, paddingHorizontal:1, gap:3 },
  active: { borderColor:c.accent },
  cart: { backgroundColor:c.action, borderRadius:14, paddingHorizontal:16 },
  count: { position:'absolute', left:15, top:-5, paddingHorizontal:4, minWidth:17, lineHeight:17, fontSize:12,
    fontWeight:'800', textAlign:'center', borderRadius:9, color:c.actionText, backgroundColor:c.action },
});
