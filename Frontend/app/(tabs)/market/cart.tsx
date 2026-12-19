import { CheckoutBill } from '../../../src/components/CheckoutBill';
import { useCallback, useMemo, useRef, useState } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import { ArrowLeft, Banknote, CircleCheck, MapPin, ReceiptText, ShoppingBasket, Trash2 } from 'lucide-react-native';
import { Platform, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { PressableScale } from '../../../src/components/PressableScale';
import { useMarketCart } from '../../../src/components/MarketCart';
import { QuantityControl } from '../../../src/components/MarketListingCard';
import { addressLine, addressesFor, addressIssue } from '../../../src/components/DeliveryAddresses';
import { CartAddressDialog, CartReviewDialog } from '../../../src/components/CartDialogs';
import SafeImage from '../../../src/components/SafeImage';
import useInventory from '../../../src/hooks/useInventory';
import { useCheckoutCustomer } from '../../../src/hooks/useCheckoutCustomer';
import useAppStore from '../../../src/store/useAppStore';
import { RazorpayPayment, useRazorpayPayment } from '../../../src/components/RazorpayPayment';
import { useAccountWorkspace } from '../../../src/components/AccountWorkspace';
import type { DeliveryAddress } from '../../../src/store/slices/authSlice';
import { displayFont, useThemeColors } from '../../../src/theme/theme';
import { cartSummary, checkoutAmounts, money, packSize, type CheckoutTerms } from '../../../src/utils/marketShop';
import { marketThumbnail } from '../../../src/utils/marketThumbnail';

type Review = Pick<ReturnType<typeof cartSummary>, 'payable' | 'total' | 'savings' | 'units'> & { address:DeliveryAddress; charges?:CheckoutTerms };

export default function MarketCartScreen() {
  const isAdmin = useAppStore(state => state.user?.role === 'admin');
  const workspace = useAccountWorkspace();
  if (isAdmin && workspace?.account.role !== 'customer') return <AdminCartAccountPrompt />;
  return <MarketCartContents />;
}

function AdminCartAccountPrompt() {
  const router = useRouter();
  const colors = useThemeColors();
  const styles = useMemo(() => createStyles(colors, true), [colors]);
  return <View style={styles.emptyCart}>
    <ShoppingBasket size={40} color={colors.accent} />
    <Text accessibilityRole="header" style={styles.name}>Choose a customer to open their cart</Text>
    <PressableScale accessibilityRole="button" onPress={() => router.navigate('/market')} style={[styles.action, styles.marketButton]}>
      <Text style={styles.actionLabel}>Go to Marketplace</Text>
    </PressableScale>
  </View>;
}

function MarketCartContents() {
  const router = useRouter();
  const c = useThemeColors();
  const { width, fontScale } = useWindowDimensions();
  const compact = width / fontScale < 940;
  const slim = width / fontScale < 580;
  const s = useMemo(() => createStyles(c, slim), [c, slim]);
  const { items, remove, ready, updating, error: cartError, refresh: refreshCart } = useMarketCart();
  const { listings, charges, error, loading, subscribeToMarketListings, fetchMarketListings } = useInventory();
  const { user, actorId, accountId, error: addressError, loading: addressLoading, save } = useCheckoutCustomer();
  const [selecting, setSelecting] = useState<'change' | 'checkout'>();
  const [chosen, setChosen] = useState<{ address:DeliveryAddress; revision?:number }>();
  const [review, setReview] = useState<Review>();
  const [placed, setPlaced] = useState(false);
  const retry = useRef(null);
  const payment = useRazorpayPayment(actorId, accountId, () => {
    refreshCart?.();
    setPlaced(true);
  }, Boolean(user?.role === 'customer' && !accountId && !review));
  useFocusEffect(useCallback(() => subscribeToMarketListings(), [subscribeToMarketListings]));
  const { lines, payable, units, total, savings, blocked } = cartSummary(items, listings);
  const belowMinimum = checkoutAmounts(total, charges).remaining > 0;
  const saved: DeliveryAddress[] = addressesFor(user);
  const address = (chosen && (accountId || chosen.revision === user?.addressBookRevision) ? chosen.address : saved[0]);
  const deliver = address && !addressIssue(address) ? address : undefined;
  const canReview = payable.length > 0 && !blocked && !belowMinimum && !updating && !payment.payment;
  const shop = () => { setPlaced(false); router.navigate('/market'); };
  const signIn = () => router.push({ pathname:'/login', params:{ shopping:'cart' } });
  const checkout = () => {
    if (!user) return signIn();
    if (!canReview) return;
    if (!deliver) return setSelecting('checkout');
    setReview({ payable, total, savings, units, charges, address:deliver });
  };
  const button = (label:string, onPress:() => void, disabled = false) =>
    <PressableScale accessibilityRole="button" disabled={disabled} style={[s.action, disabled && { opacity:0.55 }]} onPress={onPress}>
      <Text style={s.actionLabel}>{label}</Text>
    </PressableScale>;

  return <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={s.page}>
    <View style={[s.row, { justifyContent:'space-between', flexWrap:'wrap' }]}>
      <Text accessibilityRole="header" aria-level={1} style={s.heading}>Your cart</Text>
      {items.length > 0 && <PressableScale accessibilityRole="button" onPress={shop} style={s.link}>
        <ArrowLeft size={16} color={c.accent} /><Text style={s.linkLabel}>{slim ? 'Back to shop' : 'Continue shopping'}</Text>
      </PressableScale>}
    </View>
    {!!accountId && <Text style={s.copy}>Shopping for {user?.name}</Text>}
    {!!cartError && <View style={s.panel}>
      <Text accessibilityRole="alert" style={s.issue}>{cartError}</Text>
      {refreshCart && button('Retry cart', refreshCart)}
    </View>}
    {!!addressError && <Text accessibilityRole="alert" style={s.issue}>{addressError}</Text>}
    {(payment.payment || payment.error) ? <View style={s.panel}><RazorpayPayment flow={payment} primaryOnly /></View> : null}
    {placed && <View style={[s.panel, s.row, { flexWrap:'wrap' }]} accessibilityLiveRegion="polite">
      <CircleCheck color={c.success} size={24} />
      <Text style={[s.name,s.fill]}>Order placed</Text>
      {button('View orders', () => { setPlaced(false); router.navigate('/orders'); })}
    </View>}
    {!ready || (items.length > 0 && loading) ? !cartError && <Text style={s.copy}>Checking availability…</Text>
      : !items.length ? !placed && <View style={s.emptyCart} testID="empty-market-cart">
        <ShoppingBasket size={40} color={c.accent} />
        <Text style={s.name}>Your cart is empty</Text>
        <Text style={s.copy}>Add produce to review prices and quantities here.</Text>
        <PressableScale accessibilityRole="button" onPress={shop} style={[s.action, s.marketButton]}>
          <Text style={s.actionLabel}>Go to Marketplace</Text>
        </PressableScale>
      </View> : error ? <View style={s.empty}>
        <Text accessibilityRole="alert" style={s.copy}>{error}</Text>
        {button('Try again', () => fetchMarketListings())}
      </View> :
      <View style={compact ? s.stack : s.columns}>
        <View style={[s.stack, !compact && s.fill]}>
          <View style={[s.panel, { gap:0 }]}>
            <View style={s.row}>
              <ShoppingBasket size={21} color={c.accent} />
              <Text style={s.name}>Cart items</Text>
              <Text style={s.copy}>({items.reduce((n,i) => n+i.quantity,0)})</Text>
            </View>
            {lines.map(({ id, title, quantity, product, amount }) => <View key={id} style={s.line}>
              <View style={s.row}>
                {!!product && <PressableScale accessibilityRole="button" accessibilityLabel={'View ' + product.title}
                  onPress={() => router.push({ pathname:'/market/[listingId]', params:{ listingId:id } })}>
                  <SafeImage source={marketThumbnail(product.title, product.category, product.image_url)} style={s.thumb} resizeMode="cover" />
                </PressableScale>}
                <View style={[s.fill, { gap:3 }]}>
                  <Text style={s.product}>{product?.title ?? title}</Text>
                  {product ? <>
                    <Text style={s.copy}>{packSize(product.unit)} · {money(product.price)}</Text>
                    <Text numberOfLines={2} style={s.muted}>{product.is_demo ? 'Preview only' : product.farmer_name}</Text>
                  </> : <Text style={s.issue}>No longer available</Text>}
                </View>
                {(!product || quantity > 1) && <PressableScale accessibilityRole="button" accessibilityLabel={'Remove ' + title + ' from cart'}
                  disabled={updating} style={s.remove} onPress={() => remove(id)}><Trash2 size={18} color={c.textSecondary} /></PressableScale>}
                {!slim && product && <>
                  <QuantityControl listing={product} />
                  <Text style={[s.product, s.price]}>{money(amount)}</Text>
                </>}
              </View>
              {slim && product && <View style={[s.row, { justifyContent:'space-between', flexWrap:'wrap' }]}>
                <QuantityControl listing={product} /><Text style={s.product}>{money(amount)}</Text>
              </View>}
              {product && quantity > product.stock && <Text style={s.issue}>Only {product.stock} left. Reduce the quantity to continue.</Text>}
            </View>)}
            {lines.some(line => line.product?.is_demo) && <Text style={[s.copy, s.rule]}>Preview items stay in your cart and are excluded from checkout.</Text>}
          </View>
          {!!payable.length && <View style={[s.panel,{ gap:6 }]}>
            <View style={s.row}>
              <MapPin size={21} color={c.accent} />
              <Text style={[s.name,s.fill]}>Delivery address</Text>
              {!!user && <PressableScale accessibilityRole="button" disabled={addressLoading} onPress={() => setSelecting('change')} style={s.link}>
                <Text style={s.linkLabel}>{deliver ? 'Change' : 'Add address'}</Text>
              </PressableScale>}
            </View>
            {!user ? <Text style={s.copy}>Sign in to choose a saved address or add a new one.</Text>
              : deliver ? <>
                <Text style={s.product}>{[deliver.recipient, deliver.label].filter(Boolean).join(' · ')}</Text>
                <Text style={s.copy}>{addressLine(deliver)}</Text>
                {!!deliver.phone && <Text style={s.copy}>{deliver.phone}</Text>}
              </> : <Text style={s.copy}>Choose where you’d like your order delivered.</Text>}
          </View>}
        </View>
        {!!payable.length && <View style={[s.stack, !compact && { width:'35%' }]}>
          <View style={s.panel}>
            <View style={s.row}><Banknote size={21} color={c.accent} /><Text style={s.name}>Payment method</Text></View>
            <View style={[s.row,s.method]}>
              <Text style={[s.product,s.fill]}>{Platform.OS === 'web' && !accountId && charges?.online_payment && payable.every(line => line.product.online_payment)
                ? 'Cash on delivery or online payment' : 'Cash on delivery'}</Text>
            </View>
          </View>
          <View style={s.panel}>
            <View style={s.row}><ReceiptText size={21} color={c.accent} /><Text style={s.name}>Bill details</Text></View>
            <CheckoutBill subtotal={total} charges={charges} exempt={payable.every(line => line.product.exempt_hsn)} savings={savings} units={units} />
            {blocked && <Text style={s.issue}>Update unavailable items before checkout.</Text>}
            {!payable.length && !blocked && <Text style={s.issue}>Add an orderable item to check out.</Text>}
            {button(!user ? 'Sign in to check out' : !deliver ? 'Add delivery address' : 'Review order', checkout, !canReview || addressLoading)}
          </View>
        </View>}
      </View>}
    {selecting && user && <CartAddressDialog user={user} accountId={accountId} save={save} current={address}
      canSave={!addressError} advance={selecting === 'checkout'} onClose={() => setSelecting(undefined)}
      onChoose={(value:DeliveryAddress) => {
        setChosen({ address:value, revision:accountId ? user.addressBookRevision : useAppStore.getState().user?.addressBookRevision });
        setSelecting(undefined);
        if (selecting === 'checkout' && canReview) setReview({ payable, total, savings, units, charges, address:value });
      }} />}
    {review && user && <CartReviewDialog user={user} actorId={actorId} accountId={accountId} review={review} retry={retry}
      onClose={() => { setReview(undefined); void fetchMarketListings(true); }}
      onPlaced={() => {
        refreshCart?.();
        setReview(undefined);
        setPlaced(true);
      }} />}
  </ScrollView>;
}

const createStyles = (c: ReturnType<typeof useThemeColors>, slim:boolean) => StyleSheet.create({
  page:{ flexGrow:1, width:'100%', maxWidth:1180, alignSelf:'center', padding:slim ? 14 : 30, gap:slim ? 12 : 22, paddingBottom:32 },
  heading:{ fontFamily:displayFont, fontSize:slim ? 30 : 36, color:c.text, letterSpacing:-1, fontWeight:'700' },
  columns:{ flexDirection:'row', alignItems:'flex-start', gap:22 },
  stack:{ gap:slim ? 12 : 18, minWidth:0 },
  fill:{ flex:1, minWidth:0 },
  panel:{ borderWidth:1, borderColor:c.border, backgroundColor:c.surface, padding:slim ? 16 : 20, borderRadius:slim ? 22 : 26, gap:14 },
  row:{ flexDirection:'row', alignItems:'center', gap:slim ? 9 : 12 },
  line:{ marginTop:16, borderTopWidth:1, borderColor:c.border, paddingTop:16, gap:10 },
  rule:{ borderTopWidth:1, borderColor:c.border, paddingTop:14, marginTop:4 },
  method:{ backgroundColor:c.surfaceLight, borderRadius:6, padding:14 },
  empty:{ padding:24, gap:16, alignItems:'center' },
  emptyCart:{ flexGrow:1, minHeight:280, justifyContent:'center', alignItems:'center', padding:16, gap:16 },
  marketButton:{ width:'100%', maxWidth:340, minHeight:58, borderRadius:14 },
  copy:{ color:c.textSecondary, fontSize:14, lineHeight:22 },
  muted:{ color:c.textMuted, fontSize:12, lineHeight:18 },
  issue:{ color:c.danger, fontSize:14, lineHeight:22 },
  thumb:{ width:slim ? 62 : 80, height:slim ? 62 : 80, borderRadius:12 },
  name:{ color:c.text, fontSize:18, fontWeight:'700', flexShrink:1 },
  product:{ color:c.text, fontSize:16, fontWeight:'700', fontVariant:['tabular-nums'] },
  price:{ minWidth:70, maxWidth:'24%', textAlign:'right' },
  remove:{ width:44, height:44, alignItems:'center', justifyContent:'center' },
  action:{ minHeight:48, borderRadius:6, paddingHorizontal:16, backgroundColor:c.action, alignItems:'center', justifyContent:'center' },
  actionLabel:{ fontSize:16, fontWeight:'700', color:c.actionText, textAlign:'center' },
  link:{ minHeight:44, flexDirection:'row', gap:6, alignItems:'center', justifyContent:'center' },
  linkLabel:{ fontWeight:'700', fontSize:14, color:c.accent },
});
