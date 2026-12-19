import { CheckoutBill } from '../../../src/components/CheckoutBill';
import { AddressCard, AddressFields, addressesFor, blankAddress, addressIssue, shippingLine } from '../../../src/components/DeliveryAddresses';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useWindowDimensions, View, Text, StyleSheet, ScrollView, ActivityIndicator, Modal, KeyboardAvoidingView, Platform } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeft, Banknote, Check, MapPin, Minus, Plus, Store, X } from 'lucide-react-native';
import { randomUUID } from 'expo-crypto';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useThemeColors, displayFont } from '../../../src/theme/theme';
import ProductGallery from '../../../src/components/ProductGallery';
import { checkoutAmounts, money, packSize, priorPrice, relatedProduce, unitName } from '../../../src/utils/marketShop';
import useAppStore from '../../../src/store/useAppStore';
import useInventory from '../../../src/hooks/useInventory';
import { PressableScale } from '../../../src/components/PressableScale';
import { useNavigationTransition } from '../../../src/components/transitions/ScreenTransitionProvider';
import { requestCoolifyMarketplace } from '../../../src/services/coolifyMarketplace';
import { useMarketCart } from '../../../src/components/MarketCart';
import MarketListingCard, { QuantityControl } from '../../../src/components/MarketListingCard';
import { useCheckoutCustomer } from '../../../src/hooks/useCheckoutCustomer';
import { RazorpayPayment, useRazorpayPayment } from '../../../src/components/RazorpayPayment';
import { MarketPaymentOptions } from '../../../src/components/MarketPaymentOptions';
import { usePaymentChoice } from '../../../src/hooks/usePaymentChoice';
import { canPayOnline } from '../../../src/services/paymentSettings';

export default function ListingDetailScreen() {
  const { listingId, checkout } = useLocalSearchParams();
  const router = useRouter();
  const navigate = useNavigationTransition();
  const c = useThemeColors();
  const { width, fontScale } = useWindowDimensions();
  const styles = createStyles(c, width / fontScale);
  const insets = useSafeAreaInsets();
  const [charges, setCharges] = useState();
  const [listing, setListing] = useState(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const { user, accountId, actorId, loading: addressLoading, error: addressError, save } = useCheckoutCustomer();
  const cart = useMarketCart();
  const { listings, subscribeToMarketListings } = useInventory();
  useFocusEffect(useCallback(() => subscribeToMarketListings(), [subscribeToMarketListings]));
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
  const [paidOnline, setPaidOnline] = useState(false);
  const available = canPayOnline(Platform.OS === 'web', !!accountId, !!charges?.online_payment, listing ? [listing] : []);
  const { online, setOnline, preferred, loadingChoice } = usePaymentChoice(open, available, actorId);
  const payment = useRazorpayPayment(actorId, accountId, () => { setPaidOnline(true); setPlaced(true); }, false, preferred);
  const busy = useRef(false);
  const key = useRef(null);
  const opened = useRef(false);
  const back = () => router.dismissTo('/market');

  useEffect(() => {
    const request = new AbortController();
    setError('');
    setListing(null);
    void requestCoolifyMarketplace('/listings/' + listingId, { signal: request.signal })
      .then(({ listing: item, charges: terms }) => {
        if (request.signal.aborted) return;
        if (item?.id !== listingId) setError('This listing is no longer available.');
        else { setCharges(terms); setListing(item); }
      }).catch(err => { if (!request.signal.aborted) setError(err.message); });
    return () => request.abort();
  }, [listingId, retry]);

  useEffect(() => {
    if (accountId && !addressLoading && saved[0] && !addressIssue(saved[0])) setSelected(0);
  }, [accountId, addressLoading]);

  useEffect(() => {
    if ((checkout !== 'cart' && checkout !== 'buy') || opened.current || !listing || listing.id !== listingId ||
        addressLoading || listing.is_demo || user?.role !== 'customer' || user.id === listing.farmer_id || !listing.stock) return;
    if (checkout === 'cart' && (!line || line.quantity > listing.stock)) return;
    opened.current = true;
    setAmount(checkout === 'cart' ? line.quantity : 1);
    setOpen(true);
  }, [checkout, line, listing, listingId, user, addressLoading]);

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
  const suggestedCount = width / fontScale >= 1120 ? 5 : width / fontScale >= 850 ? 4 : width / fontScale >= 630 ? 3 : width / fontScale >= 310 ? 2 : 1;
  const recommendations = relatedProduce(listings, listing, suggestedCount);
  const compact = width / fontScale < 800;
  const previous = priorPrice(listing);
  const unit = unitName(listing.unit);
  const limit = Math.min(10000, listing.stock);
  const subtotal = listing.price * amount;
  const bill = checkoutAmounts(subtotal, charges);
  const total = money(bill.total);
  const placeOrder = async (online = false) => {
    if (!canBuy || bill.remaining || busy.current || useAppStore.getState().user?.id !== actorId) return;
    const message = addressIssue(form);
    if (message) { setProblem(message); return; }
    if (remember && !form.label.trim()) { setProblem('Enter an address label.'); return; }
    busy.current = true;
    setSending(true);
    setProblem('');
    try {
      if (selected < 0 && remember) {
        await save(user, [...saved, form]);
        setSelected(saved.length);
        setRemember(false);
      }
      if (useAppStore.getState().user?.id !== actorId) return;
      key.current ??= randomUUID();
      const body = {
        listing_id:listing.id, quantity:amount, idempotency_key:key.current, expected_unit_price:listing.price,
        shipping_address:shippingLine(form), shipping_city:form.city.trim(), shipping_state:form.state.trim(),
        shipping_pincode:form.pincode.trim(),
      };
      if (online) {
        await payment.start(body);
        return;
      }
      await requestCoolifyMarketplace('/orders', { method:'POST', authenticated:true, accountId, body });
      if (useAppStore.getState().user?.id !== actorId) return;
      setPlaced(true);
    } catch (err) {
      setProblem(err.message || 'Could not place the order. Check your connection and try again.');
    } finally { busy.current = false; setSending(false); }
  };
  const close = () => {
    if (busy.current || payment.busy) return;
    setOpen(false);
    if (placed) navigate('/orders', 'Orders', 'tab');
  };
  const finish = () => navigate('/orders', 'Orders', 'tab');
  return <ScrollView testID="market-detail" showsVerticalScrollIndicator={false} contentContainerStyle={styles.page}>
    <PressableScale accessibilityRole="button" onPress={back} style={styles.back}>
      <ArrowLeft size={18} color={c.accent} /><Text style={styles.link}>Back to shop</Text>
    </PressableScale>
    <View style={styles.product}>
      <View style={styles.photo}>
        <ProductGallery key={listing.id} product={listing} paused={open} />
      </View>
      <View style={styles.details}>
        <View style={styles.inline}>
          <Text style={styles.link}>{listing.category}</Text>
          <Text style={styles.body}>·</Text>
          <Text style={styles.body}>{listing.is_demo ? 'Preview' : listing.stock <= 3 ? 'Only ' + listing.stock + ' left' : 'In stock'}</Text>
        </View>
        <Text accessibilityRole="header" aria-level={1} style={styles.title}>{listing.title}</Text>
        <View style={styles.inline}><Store size={17} color={c.textSecondary} /><Text style={styles.body}>{listing.farmer_name || 'Local grower'}</Text></View>
        <View style={styles.inline}>
          <Text style={styles.price}>{money(listing.price)}<Text style={styles.body}> / {packSize(unit)}</Text></Text>
          {!!previous && <Text style={styles.old}>{money(previous)}</Text>}
          {!!previous && <Text style={styles.link}>Save {money(previous - listing.price)}</Text>}
        </View>
        {!!listing.description && <Text style={styles.body}>{listing.description}</Text>}
        {!!accountId && <Text style={styles.label}>Shopping for {user.name}</Text>}
        {!!addressError && <Text accessibilityRole="alert" style={styles.body}>{addressError}</Text>}
        {!!cart.error && <Text accessibilityRole="alert" style={styles.body}>{cart.error}</Text>}
        {listing.is_demo ? <Text style={styles.body}>Preview only · You can add this to your cart, but it isn’t available for delivery.</Text> :
          <View style={styles.purchaseInfo}>
            <View style={styles.inline}>
              <Banknote size={18} color={c.textSecondary} /><Text style={styles.body}>{available ? 'Cash on delivery or online payment' : 'Cash on delivery'}</Text>
            </View>
            {canBuy && !accountId && <PressableScale accessibilityRole="button" style={styles.back}
              onPress={() => router.push({ pathname:'/settings', params:{ section:'addresses' } })}>
              <MapPin color={c.accent} size={17} />
              <Text style={[styles.link, { flexShrink:1 }]}>{saved[0]?.city ? 'Deliver to ' + saved[0].city : 'Add delivery address'}</Text>
            </PressableScale>}
            {!!line && <Text accessibilityLiveRegion="polite" style={styles.label}>
              {line.quantity} × {packSize(unit)} in cart · {money(line.quantity * listing.price)}
            </Text>}
          </View>}
        {user?.id === listing.farmer_id && <PressableScale style={styles.action} accessibilityRole="button"
          onPress={() => navigate('/inventory', 'Inventory', 'tab')}><Text style={styles.actionLabel}>Manage listing</Text></PressableScale>}
        {placed && !open ? <PressableScale style={styles.action} accessibilityRole="button" onPress={finish}>
          <Text style={styles.actionLabel}>View orders</Text>
        </PressableScale> : !placed && (!user || user.role === 'customer') && <View style={[styles.buy, compact && { flexDirection:'column' }]}>
          <View style={!compact && { flex:1 }}><QuantityControl listing={listing} full /></View>
          {!listing.is_demo && (!user || canBuy) && <PressableScale style={[styles.action, !compact && { flex:1 }]}
            accessibilityRole="button" disabled={addressLoading || (!user && !cart.ready) || !listing.stock}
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
          </PressableScale>}
        </View>}
      </View>
    </View>

    {recommendations.length > 0 && <View style={styles.suggestions}>
      <View style={styles.inline}>
        <Text accessibilityRole="header" aria-level={2} style={[styles.recommendTitle, { flex:1 }]}>You may also like</Text>
        <PressableScale accessibilityRole="button" style={styles.back}
          onPress={() => router.navigate('/market')}><Text style={styles.link}>View all</Text></PressableScale>
      </View>
      <View style={{ flexDirection:'row', gap:compact ? 10 : 14 }}>
        {recommendations.map(item => <View key={item.id} style={{ flex:1, minWidth:0, maxWidth:240 }}>
          <MarketListingCard listing={item} compact={compact || width / fontScale / suggestedCount < 250} canBuy={!user || user.role === 'customer'} now={Date.now()} />
        </View>)}
      </View>
    </View>}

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
            <Text style={styles.body}>{paidOnline ? 'Payment confirmed by Razorpay' : listing.title + ' · ' + total + ' due on delivery'}</Text>
            <PressableScale style={styles.action} onPress={close} accessibilityRole="button"><Text style={styles.actionLabel}>View orders</Text></PressableScale>
          </View> : <>
            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
              <Text style={styles.label}>{listing.title} · {money(listing.price)} / {unit}</Text>
              <View style={styles.inline}>
                <PressableScale style={styles.icon} accessibilityLabel="Decrease quantity" accessibilityRole="button" disabled={sending || !!payment.payment || amount <= 1}
                  onPress={() => setAmount(q => q - 1)}><Minus color={c.accent} size={18} /></PressableScale>
                <Text style={styles.label}>{amount} × {packSize(unit)}</Text>
                <PressableScale style={styles.icon} accessibilityLabel="Increase quantity" accessibilityRole="button" disabled={sending || !!payment.payment || amount >= limit}
                  onPress={() => setAmount(q => q + 1)}><Plus color={c.accent} size={18} /></PressableScale>
              </View>
              <CheckoutBill subtotal={subtotal} charges={charges} exempt={!!listing.exempt_hsn} savings={previous ? (previous-listing.price)*amount : 0} units={amount} />
              <Text style={styles.label}>Deliver to</Text>
              {saved.map((address, index) => <AddressCard key={index} index={index} address={address}
                selected={selected === index} onSelect={() => { if (!sending && !payment.payment) { setSelected(index); setRemember(false); setProblem(''); } }} />)}
              {!!saved.length && <PressableScale accessibilityRole="radio" aria-checked={selected === -1} accessibilityState={{ checked:selected === -1 }}
                style={styles.back} disabled={sending || !!payment.payment} onPress={() => { setProblem(''); setSelected(-1); setDraft(blankAddress(user)); }}>
                <Plus size={17} color={c.accent} /><Text style={styles.link}>Use a different address</Text>
              </PressableScale>}
              {selected < 0 && <>
                <AddressFields form={draft} onChange={value => { setProblem(''); setDraft(value); }} disabled={sending || !!payment.payment} withLabel={remember} />
                {saved.length < 10 && <PressableScale style={styles.back} accessibilityRole="checkbox" aria-checked={remember}
                  disabled={sending || !!payment.payment} accessibilityState={{ checked:remember }} onPress={() => setRemember(!remember)}>
                  <View style={styles.box}>{remember && <Check color={c.accent} size={16} />}</View>
                  <Text style={styles.label}>Save address to my account</Text>
                </PressableScale>}
              </>}
              <MarketPaymentOptions online={online} onChange={setOnline} available={available} preferred={preferred}
                disabled={sending || payment.busy || Boolean(payment.payment)} />
            </ScrollView>
            <View style={styles.summary}>
              {!!problem && <Text accessibilityRole="alert" style={styles.problem}>{problem}</Text>}
              {loadingChoice && <Text style={styles.body}>Loading payment preference…</Text>}
              {online && !loadingChoice && <RazorpayPayment flow={payment} onStart={() => placeOrder(true)} disabled={(sending && !payment.payment) || !!bill.remaining} />}
              {!online && !loadingChoice && <>
                <Text style={styles.label} accessibilityLiveRegion="polite">Cash on delivery · {total}</Text>
                <PressableScale accessibilityRole="button" disabled={sending || payment.busy || !!bill.remaining} style={styles.action} onPress={() => placeOrder()}>
                  <Text style={styles.actionLabel}>{sending ? 'Placing order…' : 'Place order · Cash on delivery'}</Text>
                </PressableScale>
              </>}
            </View>
          </>}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  </ScrollView>;
}

const createStyles = (c, width) => StyleSheet.create({
  center:{ flex:1, padding:20, gap:14, justifyContent:'center', alignItems:'center' },
  page:{ width:'100%', maxWidth:1200, alignSelf:'center', paddingHorizontal:width < 720 ? 14 : 32, paddingBottom:40, paddingTop:12, gap:12 },
  back:{ minHeight:44, flexDirection:'row', alignSelf:'flex-start', alignItems:'center', gap:8 },
  link:{ fontSize:15, color:c.accent, fontWeight:'700' },
  product:{ flexDirection:width < 800 ? 'column' : 'row', gap:width < 800 ? 14 : 42, alignItems:'center' },
  photo:width < 800 ? { width:'100%' } : { flex:1.15, minWidth:0 },
  purchaseInfo:{ borderTopWidth:1, borderColor:c.border, paddingTop:14, gap:5 },
  buy:{ flexDirection:'row', gap:10 },
  suggestions:{ marginTop:14, gap:12, borderTopWidth:1, borderColor:c.border, paddingTop:12 },
  recommendTitle:{ fontSize:width < 720 ? 22 : 26, fontWeight:'700', fontFamily:displayFont, color:c.text, letterSpacing:-.6 },
  details:{ gap:12, minWidth:0, ...(width < 800 ? { width:'100%' } : { flex:1 }) },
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
