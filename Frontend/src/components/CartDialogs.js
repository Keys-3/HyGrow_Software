import { CheckoutBill } from './CheckoutBill';
import { useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Check, Plus, X } from 'lucide-react-native';
import { randomUUID } from 'expo-crypto';
import { AddressCard, AddressFields, addressLine, addressesFor, blankAddress, addressIssue, saveAddresses, shippingLine } from './DeliveryAddresses';
import { PressableScale } from './PressableScale';
import { requestCoolifyMarketplace } from '../services/coolifyMarketplace';
import useAppStore from '../store/useAppStore';
import { useThemeColors } from '../theme/theme';
import { money, packSize } from '../utils/marketShop';
import { RazorpayPayment, useRazorpayPayment } from './RazorpayPayment';
import { MarketPaymentOptions } from './MarketPaymentOptions';
import { canPayOnline } from '../services/paymentSettings';
import { usePaymentChoice } from '../hooks/usePaymentChoice';

function CartDialog({ title, onClose, busy, problem, children, action, onSubmit }) {
  const c = useThemeColors();
  const insets = useSafeAreaInsets();
  return <Modal visible transparent animationType="fade" onRequestClose={() => { if (!busy) onClose(); }}>
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={[styles.overlay, { backgroundColor:c.overlay, paddingTop:insets.top+12, paddingBottom:insets.bottom+12 }]}>
      <View accessibilityViewIsModal style={[styles.sheet, { backgroundColor:c.surface }]}>
        <View style={styles.row}>
          <Text accessibilityRole="header" style={{ color:c.text, fontSize:21, fontWeight:'800', flex:1 }}>{title}</Text>
          <PressableScale accessibilityRole="button" accessibilityLabel="Close" disabled={busy} onPress={onClose} style={styles.close}>
            <X size={21} color={c.text} />
          </PressableScale>
        </View>
        <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.list}>
          {children}
        </ScrollView>
        {!!problem && <Text accessibilityRole="alert" style={{ color:c.danger, fontSize:15 }}>{problem}</Text>}
        {action && <PressableScale accessibilityRole="button" disabled={busy} onPress={onSubmit} style={[styles.button, { backgroundColor:c.action }]}>
          <Text style={{ color:c.actionText, fontWeight:'700', fontSize:16 }}>{busy ? 'Please wait…' : action}</Text>
        </PressableScale>}
      </View>
    </KeyboardAvoidingView>
  </Modal>;
}

export function CartAddressDialog({ user, current, onChoose, onClose, save = saveAddresses, accountId, canSave = true, advance = false }) {
  const saved = addressesFor(user);
  const c = useThemeColors();
  const match = saved.find(item => JSON.stringify(item) === JSON.stringify(current));
  const [form, setForm] = useState(match ?? current ?? saved[0] ?? blankAddress(user));
  const [editing, setEditing] = useState(!saved.includes(form) || !!addressIssue(form));
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const choose = async () => {
    const issue = addressIssue(form);
    if (issue) { setEditing(true); setProblem(issue); return; }
    if (editing && remember) {
      if (!form.label.trim()) { setProblem('Enter an address label.'); return; }
      setBusy(true);
      try { await save(user, [...saved, form]); }
      catch (e) { setProblem(e.message); setBusy(false); return; }
    }
    onChoose(editing && !remember ? { ...form, label:'' } : form);
  };
  return <CartDialog title="Delivery address" busy={busy} onClose={onClose} action={advance ? 'Continue to review' : 'Deliver here'} onSubmit={choose} problem={problem}>
    {saved.map((address,index) => <AddressCard key={index} address={address} index={index}
      selected={!editing && form === address} onSelect={() => {
        if (busy) return;
        setProblem(''); setForm(address); setEditing(false); setRemember(false);
      }} />)}
    {!editing ? <PressableScale accessibilityRole="button" style={styles.button}
      onPress={() => { setEditing(true); setForm(blankAddress(user)); setProblem(''); }}>
      <Plus size={18} color={c.accent} /><Text style={{ color:c.accent, fontWeight:'700' }}>Use a different address</Text>
    </PressableScale> : <>
      <AddressFields form={form} onChange={value => { setForm(value); setProblem(''); }} disabled={busy} withLabel={remember} />
      {canSave && saved.length < 10 && <PressableScale accessibilityRole="checkbox" aria-checked={remember} accessibilityState={{ checked:remember }}
        onPress={() => setRemember(!remember)} style={[styles.row, { minHeight:44 }]} disabled={busy}>
        <View style={[styles.box, { borderColor:c.borderStrong }]}>{remember && <Check size={16} color={c.accent} />}</View>
        <Text style={{ color:c.text, fontSize:15, flex:1 }}>{accountId ? 'Save address to customer account' : 'Save address to my account'}</Text>
      </PressableScale>}
    </>}
  </CartDialog>;
}

export function CartReviewDialog({ user, actorId = user.id, accountId, review, onClose, onPlaced, retry }) {
  const c = useThemeColors();
  const { payable, total, address } = review;
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const available = canPayOnline(Platform.OS === 'web', !!accountId, !!review.charges?.online_payment, payable.map(line => line.product));
  const { online, setOnline, preferred, loadingChoice } = usePaymentChoice(true, available, actorId);
  const payment = useRazorpayPayment(actorId, accountId, () => { retry.current = null; onPlaced(); }, false, preferred);
  const place = async (online = false) => {
    if (submitting.current) return;
    if (actorId !== useAppStore.getState().user?.id) {
      setProblem('Your sign-in session changed. Reopen the cart to continue.');
      return;
    }
    submitting.current = true;
    setBusy(true);
    setProblem('');
    const body = {
      shipping_address:shippingLine(address), shipping_city:address.city.trim(),
      shipping_state:address.state.trim(), shipping_pincode:address.pincode.trim(),
      items:payable.map(({ product, quantity }) => ({ listing_id:product.id, quantity, expected_unit_price:product.price })),
    };
    try {
      // Reuse the exact request on retry, including after closing and reopening review.
      const signature = JSON.stringify(body);
      if (retry.current?.signature !== signature) {
        retry.current = { signature, body:{ ...body, items:body.items.map(line => ({ ...line, idempotency_key:randomUUID() })) } };
      }
      if (online) {
        await payment.start(retry.current.body);
        return;
      }
      const result = await requestCoolifyMarketplace('/orders/cart', {
        method:'POST', authenticated:true, accountId, body:retry.current.body,
      });
      if (actorId !== useAppStore.getState().user?.id) return;
      if (result.orders?.length !== payable.length) throw new Error('Check Orders to confirm your purchase before trying again.');
      retry.current = null;
      onPlaced();
    } catch (error) {
      setProblem(error.message || 'Could not place your order. Check Orders before trying again.');
    } finally { submitting.current = false; setBusy(false); }
  };
  return <CartDialog title="Review order" onClose={onClose} busy={busy || payment.busy} problem={problem}
    action={online || loadingChoice ? undefined : 'Place order · Cash on delivery'} onSubmit={() => place()}>
    <Text style={[styles.label,{ color:c.text }]}>Deliver to {address.recipient}</Text>
    <Text style={{ color:c.textSecondary, fontSize:15, lineHeight:22 }}>
      {[addressLine(address), address.phone].filter(Boolean).join(', ')}
    </Text>
    {payable.map(({ product, quantity, amount }) => <View key={product.id} style={styles.row}>
      <Text style={{ flex:1, fontSize:15, color:c.text }}>{product.title} · {packSize(product.unit)} × {quantity}</Text>
      <Text style={[styles.label,{ color:c.text }]}>{money(amount)}</Text>
    </View>)}
    <MarketPaymentOptions online={online} onChange={setOnline} available={available} preferred={preferred}
      disabled={busy || payment.busy || Boolean(payment.payment)} />
    {loadingChoice && <Text style={{ color: c.textSecondary }}>Loading payment preference…</Text>}
    {online && !loadingChoice && <RazorpayPayment flow={payment} onStart={() => place(true)} disabled={busy && !payment.payment} />}
    <CheckoutBill subtotal={total} charges={review.charges} exempt={payable.every(line => line.product.exempt_hsn)} savings={review.savings} units={review.units} />
    {payable.length > 1 && <Text style={{ color:c.textSecondary, fontSize:14, lineHeight:21 }}>
      You’ll see a separate order for each product so you can track it individually.
    </Text>}
  </CartDialog>;
}

const styles = StyleSheet.create({
  overlay:{ flex:1, paddingHorizontal:12, alignItems:'center', justifyContent:'center' },
  sheet:{ width:'100%', maxWidth:520, maxHeight:'100%', minHeight:0, flexShrink:1, padding:18, paddingTop:10, borderRadius:20, gap:12 },
  scroll:{ flexGrow:0, flexShrink:1, minHeight:0 },
  list:{ gap:14, paddingVertical:4 },
  close:{ width:44, height:44, alignItems:'center', justifyContent:'center' },
  row:{ flexDirection:'row', alignItems:'center', gap:10 },
  label:{ fontSize:16, fontWeight:'700' },
  box:{ width:21, height:21, alignItems:'center', justifyContent:'center', borderWidth:1, borderRadius:5 },
  button:{ minHeight:48, paddingHorizontal:14, borderRadius:12, flexDirection:'row', alignItems:'center', justifyContent:'center', gap:6 },
});
