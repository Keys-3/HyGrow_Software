import { AddressCard, AddressFields, addressesFor, blankAddress, addressIssue, shippingLine, saveAddresses } from '../../../src/components/DeliveryAddresses';
import { useEffect, useRef, useState } from 'react';
import { useWindowDimensions, View, Text, StyleSheet, ScrollView, ActivityIndicator, Modal, KeyboardAvoidingView, Platform } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeft, Banknote, Check, Minus, Plus, Store, X } from 'lucide-react-native';
import { randomUUID } from 'expo-crypto';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useThemeColors, displayFont } from '../../../src/theme/theme';
import { getProduceImageSource } from '../../../src/utils/produceImages';
import { money, priorPrice, unitName } from '../../../src/utils/marketShop';
import useAppStore from '../../../src/store/useAppStore';
import SafeImage from '../../../src/components/SafeImage';
import { PressableScale } from '../../../src/components/PressableScale';
import { useNavigationTransition } from '../../../src/components/transitions/ScreenTransitionProvider';
import { requestCoolifyMarketplace } from '../../../src/services/coolifyMarketplace';
import { useMarketCart } from '../../../src/components/MarketCart';
import { QuantityControl } from '../../../src/components/MarketListingCard';

export default function ListingDetailScreen() {
  const { listingId, checkout } = useLocalSearchParams();
  const router = useRouter();
  const navigate = useNavigationTransition();
  const c = useThemeColors();
  const { width, fontScale } = useWindowDimensions();
  const styles = createStyles(c, width / fontScale);
  const insets = useSafeAreaInsets();
  const [listing, setListing] = useState(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const user = useAppStore(state => state.user);
  const cart = useMarketCart();
  const line = cart.items.find(item => item.id === listingId);
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(1);
  const saved = addressesFor(user);
  const [selected, setSelected] = useState(() => saved.length && !addressIssue(saved[0]) ? 0 : -1);
  const [draft, setDraft] = useState(() => saved[0] || blankAddress(user));
  const [remember, setRemember] = useState(false);
  const form = saved[selected] ?? draft;
  const [problem, setProblem] = useState('');
  const [sending, setSending] = useState(false);
  const [placed, setPlaced] = useState(false);
  const busy = useRef(false);
  const key = useRef(null);
  const opened = useRef(false);
  const back = () => router.canGoBack() ? router.back() : router.replace('/market');

  useEffect(() => {
    const request = new AbortController();
    setError('');
    setListing(null);
    void requestCoolifyMarketplace('/listings/' + listingId, { signal: request.signal })
      .then(({ listing: item }) => {
        if (request.signal.aborted) return;
        if (item?.id !== listingId) setError('This listing is no longer available.');
        else setListing(item);
      }).catch(err => { if (!request.signal.aborted) setError(err.message); });
    return () => request.abort();
  }, [listingId, retry]);

  useEffect(() => {
    if (checkout !== 'cart' || opened.current || !line || !listing || listing.id !== listingId ||
        listing.is_demo || user?.role !== 'customer' || user.id === listing.farmer_id || line.quantity > listing.stock) return;
    opened.current = true;
    setAmount(line.quantity);
    setOpen(true);
  }, [checkout, line, listing, listingId, user]);

  if (!listing) return <View style={styles.center}>
    {error ? <>
      <Text style={styles.body} accessibilityRole="alert">{error}</Text>
      <PressableScale style={styles.action} accessibilityRole="button" onPress={() => setRetry(n => n + 1)}>
        <Text style={styles.actionLabel}>Try again</Text>
      </PressableScale>
      <PressableScale style={styles.back} accessibilityRole="button" onPress={back}><Text style={styles.link}>Go back</Text></PressableScale>
    </> : <ActivityIndicator color={c.accent} accessibilityLabel="Loading produce" />}
  </View>;

  const canBuy = !listing.is_demo && user?.role === 'customer' && listing.farmer_id !== user.id;
  const previous = priorPrice(listing);
  const unit = unitName(listing.unit);
  const limit = Math.min(10000, listing.stock);
  const total = money(listing.price * amount);
  const placeOrder = async () => {
    if (!canBuy || busy.current || useAppStore.getState().user?.id !== user.id) return;
    const message = addressIssue(form);
    if (message) { setProblem(message); return; }
    if (remember && !form.label.trim()) { setProblem('Enter an address label.'); return; }
    busy.current = true;
    setSending(true);
    setProblem('');
    try {
      if (selected < 0 && remember) {
        await saveAddresses(user, [...saved, form]);
        setSelected(saved.length);
        setRemember(false);
      }
      if (useAppStore.getState().user?.id !== user.id) return;
      key.current ??= randomUUID();
      await requestCoolifyMarketplace('/orders', { method:'POST', authenticated:true, body:{
        listing_id:listing.id, quantity:amount, idempotency_key:key.current, expected_unit_price:listing.price,
        shipping_address:shippingLine(form), shipping_city:form.city.trim(), shipping_state:form.state.trim(),
        shipping_pincode:form.pincode.trim(),
      } });
      if (useAppStore.getState().user?.id !== user.id) return;
      cart.remove(listing.id);
      setPlaced(true);
    } catch (err) {
      setProblem(err.message || 'Could not place the order. Check your connection and try again.');
    } finally { busy.current = false; setSending(false); }
  };
  const close = () => {
    if (busy.current) return;
    setOpen(false);
    if (placed) navigate('/orders', 'Orders', 'tab');
  };
  const finish = () => navigate('/orders', 'Orders', 'tab');
  return <ScrollView contentContainerStyle={styles.page}>
    <PressableScale accessibilityRole="button" onPress={back} style={styles.back}>
      <ArrowLeft size={18} color={c.accent} /><Text style={styles.link}>Back</Text>
    </PressableScale>
    <View style={styles.product}>
      <View style={styles.photo}>
        <SafeImage source={getProduceImageSource(listing.title, listing.category, listing.image_url)}
          accessibilityLabel={listing.title} style={styles.image} resizeMode="cover" />
      </View>
      <View style={styles.details}>
        <Text style={styles.link}>{listing.category}</Text>
        <Text accessibilityRole="header" aria-level={1} style={styles.title}>{listing.title}</Text>
        <View style={styles.inline}><Store size={17} color={c.textSecondary} /><Text style={styles.body}>{listing.farmer_name || 'Local grower'}</Text></View>
        <View style={styles.inline}>
          <Text style={styles.price}>{money(listing.price)}<Text style={styles.body}> / {unit}</Text></Text>
          {!!previous && <Text style={styles.old}>{money(previous)}</Text>}
          {!!previous && <Text style={styles.link}>Save {money(previous - listing.price)}</Text>}
        </View>
        <Text style={styles.body}>{listing.stock} {/^\d/.test(unit) ? 'packs' : unit} available</Text>
        {!!listing.description && <Text style={styles.body}>{listing.description}</Text>}
        {listing.is_demo ? <Text style={styles.link}>Demo item · You can try it in your cart, but it can’t be ordered.</Text> :
          <View style={styles.inline}><Banknote size={18} color={c.textSecondary} /><Text style={styles.body}>Cash on delivery</Text></View>}
        {user?.id === listing.farmer_id && <PressableScale style={styles.action} accessibilityRole="button"
          onPress={() => navigate('/inventory', 'Inventory', 'tab')}><Text style={styles.actionLabel}>Manage listing</Text></PressableScale>}
        {listing.is_demo ? (!user || user.role === 'customer') && <QuantityControl listing={listing} full /> : placed && open ? null : placed ? <PressableScale style={styles.action} accessibilityRole="button" onPress={finish}>
          <Text style={styles.actionLabel}>View orders</Text></PressableScale> : (!user || canBuy) && <>
          <QuantityControl listing={listing} full />
          <PressableScale style={styles.action} accessibilityRole="button" disabled={!cart.ready || !listing.stock}
            onPress={() => {
              if (!user) {
                cart.add(listing);
                router.push({ pathname:'/login', params:{ shopping:'cart' } });
                return;
              }
              setAmount(Math.min(line?.quantity || 1, limit));
              setOpen(true);
            }}>
            <Text style={styles.actionLabel}>{!user ? 'Sign in to buy' : line ? 'Checkout' : 'Buy now'}</Text>
          </PressableScale>
        </>}
      </View>
    </View>

    <Modal visible={open} animationType="fade" transparent onRequestClose={close}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={[styles.overlay, { paddingTop:insets.top + 12, paddingBottom:insets.bottom + 12 }]}>
        <View style={styles.modal}>
          <View style={styles.heading}>
            <Text accessibilityRole="header" style={styles.price}>{placed ? 'Order placed' : 'Checkout'}</Text>
            <PressableScale style={styles.icon} accessibilityRole="button" accessibilityLabel="Close checkout" onPress={close} disabled={sending}>
              <X size={20} color={c.text} />
            </PressableScale>
          </View>
          {placed ? <View style={styles.success}>
            <Check size={28} color={c.success} />
            <Text style={styles.body}>{listing.title} · {total} due on delivery</Text>
            <PressableScale style={styles.action} onPress={close} accessibilityRole="button"><Text style={styles.actionLabel}>View orders</Text></PressableScale>
          </View> : <>
            <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
              <Text style={styles.label}>{listing.title} · {money(listing.price)} / {unit}</Text>
              <View style={styles.inline}>
                <PressableScale style={styles.icon} accessibilityLabel="Decrease quantity" accessibilityRole="button" disabled={sending || amount <= 1}
                  onPress={() => setAmount(q => q - 1)}><Minus color={c.accent} size={18} /></PressableScale>
                <Text style={styles.label}>{amount} {unit}</Text>
                <PressableScale style={styles.icon} accessibilityLabel="Increase quantity" accessibilityRole="button" disabled={sending || amount >= limit}
                  onPress={() => setAmount(q => q + 1)}><Plus color={c.accent} size={18} /></PressableScale>
              </View>
              <Text style={styles.label}>Deliver to</Text>
              {saved.map((address, index) => <AddressCard key={index} index={index} address={address}
                selected={selected === index} onSelect={() => { if (!sending) { setSelected(index); setRemember(false); setProblem(''); } }} />)}
              {!!saved.length && <PressableScale accessibilityRole="radio" aria-checked={selected === -1} accessibilityState={{ checked:selected === -1 }}
                style={styles.back} disabled={sending} onPress={() => { setProblem(''); setSelected(-1); setDraft(blankAddress(user)); }}>
                <Plus size={17} color={c.accent} /><Text style={styles.link}>Use a different address</Text>
              </PressableScale>}
              {selected < 0 && <>
                <AddressFields form={draft} onChange={value => { setProblem(''); setDraft(value); }} disabled={sending} withLabel={remember} />
                {saved.length < 10 && <PressableScale style={styles.back} accessibilityRole="checkbox" aria-checked={remember}
                  disabled={sending} accessibilityState={{ checked:remember }} onPress={() => setRemember(!remember)}>
                  <View style={styles.box}>{remember && <Check color={c.accent} size={16} />}</View>
                  <Text style={styles.label}>Save address to my account</Text>
                </PressableScale>}
              </>}
            </ScrollView>
            <View style={styles.summary}>
              {!!problem && <Text accessibilityRole="alert" style={styles.problem}>{problem}</Text>}
              <Text style={styles.label} accessibilityLiveRegion="polite">Cash on delivery · {total}</Text>
              <PressableScale accessibilityRole="button" disabled={sending} style={styles.action} onPress={placeOrder}>
                <Text style={styles.actionLabel}>{sending ? 'Placing order…' : 'Place order'}</Text>
              </PressableScale>
            </View>
          </>}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  </ScrollView>;
}

const createStyles = (c, width) => StyleSheet.create({
  center:{ flex:1, padding:20, gap:14, justifyContent:'center', alignItems:'center' },
  page:{ width:'100%', maxWidth:1170, alignSelf:'center', padding:width < 720 ? 16 : 32, gap:16 },
  back:{ minHeight:44, flexDirection:'row', alignSelf:'flex-start', alignItems:'center', gap:8 },
  link:{ fontSize:15, color:c.accent, fontWeight:'700' },
  product:{ flexDirection:width < 800 ? 'column' : 'row', gap:width < 800 ? 22 : 46, alignItems:'center' },
  photo:width < 800 ? { width:'100%', aspectRatio:1.6 } : { flex:1.2, aspectRatio:1.2 },
  image:{ width:'100%', height:'100%', position:'absolute', borderRadius:20, backgroundColor:c.surfaceLight },
  details:{ gap:16, minWidth:0, ...(width < 800 ? { width:'100%' } : { flex:1 }) },
  title:{ fontSize:width < 720 ? 32 : 44, fontFamily:displayFont, fontWeight:'700', color:c.text, letterSpacing:-1 },
  price:{ fontSize:26, fontWeight:'800', color:c.text },
  old:{ textDecorationLine:'line-through', fontSize:17, color:c.textMuted },
  body:{ fontWeight:'500', flexShrink:1, fontSize:16, lineHeight:24, color:c.textSecondary },
  inline:{ flexDirection:'row', alignItems:'center', flexWrap:'wrap', gap:10 },
  overlay:{ flex:1, backgroundColor:'rgba(0,0,0,0.52)', alignItems:'center', justifyContent:'center', paddingHorizontal:12 },
  modal:{ width:'100%', maxWidth:540, maxHeight:'100%', borderRadius:18, overflow:'hidden', backgroundColor:c.surface },
  heading:{ padding:16, flexDirection:'row', alignItems:'center', justifyContent:'space-between' },
  icon:{ width:44, height:44, alignItems:'center', justifyContent:'center', backgroundColor:c.surfaceLight, borderRadius:12 },
  form:{ paddingHorizontal:18, paddingBottom:18, gap:14 },
  box:{ width:20, height:20, alignItems:'center', justifyContent:'center', borderWidth:1, borderColor:c.borderStrong, borderRadius:5 },
  label:{ fontSize:15, fontWeight:'700', color:c.text },
  summary:{ gap:12, padding:16, borderTopWidth:1, borderColor:c.border },
  action:{ minHeight:48, paddingHorizontal:16, justifyContent:'center', alignItems:'center', backgroundColor:c.action, borderRadius:12 },
  actionLabel:{ fontSize:16, fontWeight:'700', color:c.actionText },
  problem:{ color:c.danger, fontSize:14 },
  success:{ padding:20, gap:16, alignItems:'center' },
});
