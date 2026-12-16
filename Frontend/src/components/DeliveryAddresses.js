import { useMemo, useState } from 'react';
import { StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { Check, MapPin, Plus } from 'lucide-react-native';
import { PressableScale } from './PressableScale';
import { PostalFields } from './PostalFields';
import useAppStore from '../store/useAppStore';
import { saveDeliveryAddresses } from '../services/coolifyAccount';
import { useThemeColors } from '../theme/theme';
import { deliveryLocation } from '../utils/marketShop';

export function blankAddress(user) {
  return { label:'Home', recipient:user?.name || '', phone:user?.phone || '', address:'', city:'', state:'', pincode:'' };
}

export function addressesFor(user) {
  if (user?.deliveryAddresses) return user.deliveryAddresses;
  if (!user?.address) return [];
  return [{ ...blankAddress(user), address:user.address, city:user.city || '', state:user.state || '', pincode:user.pincode || '' }];
}

export const shippingLine = form => [form.recipient.trim(), form.phone.trim(), form.address.trim()].filter(Boolean).join(', ');

export const addressLine = form => [form.address, deliveryLocation(form.city, form.state, form.pincode)].filter(Boolean).join(', ');

export function addressIssue(form) {
  if (!form.recipient.trim() || !form.address.trim() || !form.city.trim() || !form.state.trim() || !form.pincode.trim())
    return 'Enter the recipient, address, city, state and postal code for delivery.';
  if (form.phone.trim() && (!/^[+() 0-9-]+$/.test(form.phone) || form.phone.replace(/\D/g,'').length < 7))
    return 'Enter a valid delivery phone number.';
  if (shippingLine(form).length > 500) return 'Shorten the address and contact details to 500 characters.';
  return '';
}

export async function saveAddresses(user, addresses) {
  const updated = await saveDeliveryAddresses(user, addresses);
  const store = useAppStore.getState();
  if (user.id !== store.user?.id) throw new Error('Your sign-in session changed.');
  store.updateUser({ deliveryAddresses:updated.deliveryAddresses, addressBookRevision:updated.addressBookRevision,
    address:undefined, city:undefined, state:undefined, pincode:undefined });
}

export function AddressFields({ form, onChange, disabled, withLabel = true }) {
  const colors = useThemeColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const fields = [
    ...(withLabel ? [['label','Address label','off','Home or work…',40]] : []),
    ['recipient','Recipient','name','Full name…',100],
    ['phone','Delivery phone (optional)','tel','Phone number…',30],
    ['address','Address','street-address','Street and apartment…',500],
  ];
  return <View style={styles.fields}>
    <View style={styles.contactFields}>{fields.map(([key,label,autoComplete,placeholder,maxLength]) =>
    <View key={key} style={[styles.group, key === 'address' ? styles.street : styles.contact]}>
      <Text style={styles.label}>{label}</Text>
      <TextInput style={styles.input} accessibilityLabel={'Shipping ' + label.toLowerCase()} autoComplete={autoComplete}
        editable={!disabled} placeholder={placeholder} placeholderTextColor={colors.textMuted} maxLength={maxLength}
        keyboardType={key === 'phone' ? 'phone-pad' : 'default'} value={form[key]}
        onChangeText={value => onChange({ ...form, [key]:value })} />
    </View>)}</View>
    <PostalFields form={form} onChange={onChange} disabled={disabled} shipping />
  </View>;
}

export function AddressCard({ address, selected = false, onSelect, index, children }) {
  const colors = useThemeColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const content = <>
    <View style={styles.row}>
      <MapPin size={17} color={colors.accent} />
      <Text style={styles.title}>{address.label}{index === 0 ? ' · Default' : ''}</Text>
      {selected && <Check size={19} color={colors.accent} />}
    </View>
    <Text style={styles.label}>{address.recipient}</Text>
    <Text style={styles.copy}>{addressLine(address)}</Text>
    {!!address.phone && <Text style={styles.copy}>{address.phone}</Text>}
  </>;
  return onSelect ? <PressableScale style={[styles.card, selected && { borderColor:colors.accent, backgroundColor:colors.activeTint }]}
    accessibilityRole="radio" aria-checked={selected} accessibilityState={{ checked:selected }} onPress={onSelect}>{content}</PressableScale>
    : <View style={styles.card}>{content}{children}</View>;
}

export function DeliveryAddresses({ user, onSave = saveAddresses }) {
  const colors = useThemeColors();
  const { width, fontScale } = useWindowDimensions();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const saved = addressesFor(user);
  const [edit, setEdit] = useState(null);
  const [removing, setRemoving] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const reset = () => { setError(''); setEdit(null); setRemoving(null); setNotice(''); };
  const save = async next => {
    if (busy) return;
    if (edit) {
      const message = addressIssue(edit.form) || (!edit.form.label.trim() && 'Enter an address label.');
      if (message) { setError(message); return; }
    }
    setBusy(true);
    try {
      await onSave(user, next);
      reset();
      setNotice('Addresses updated.');
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  };
  const action = (text, handler, kind, icon) => <PressableScale disabled={busy} accessibilityRole="button"
    style={[styles.action, kind === 'primary' && styles.primary, kind === 'danger' && styles.remove,
      kind === 'primary' && width / fontScale >= 600 && { alignSelf:'flex-start' }]} onPress={handler}>
    {icon}<Text style={[styles.link, kind === 'danger' && { color:colors.danger }, kind === 'primary' && { color:colors.actionText }]}>
      {text}
    </Text>
  </PressableScale>;
  return <View style={styles.fields}>
    {edit ? <>
      <AddressFields form={edit.form} disabled={busy} onChange={form => { setError(''); setEdit({ ...edit, form }); }} />
      <View style={styles.row}>
        {action(busy ? 'Saving…' : 'Save address', () => { const next = [...saved]; next[edit.index] = edit.form; void save(next); }, 'primary')}
        {action('Cancel', reset)}
      </View>
    </> : <>
      {!saved.length && <Text style={styles.copy}>Save a delivery address to use at checkout.</Text>}
      {saved.map((address, index) => <AddressCard key={index} address={address} index={index}>
        {removing === index ? <>
          <Text style={styles.copy}>Remove this address? Existing orders will keep their delivery details.</Text>
          <View style={[styles.row, styles.addressActions]}>
            {action('Cancel', reset)}
            {action('Remove address', () => save(saved.filter((_,i) => i !== index)), 'danger')}
          </View>
        </> : <View style={[styles.row, styles.addressActions]}>
          {action('Edit', () => { reset(); setEdit({ index, form:address }); })}
          {index > 0 && action('Make default', () => save([address, ...saved.filter((_,i) => i !== index)]))}
          {action('Remove', () => { reset(); setRemoving(index); }, 'danger')}
        </View>}
      </AddressCard>)}
      {saved.length < 10 && action('Add address', () => {
        reset();
        setEdit({ index:saved.length, form:{ ...blankAddress(user), label:saved.length ? '' : 'Home' } });
      }, 'primary', <Plus size={18} color={colors.actionText} />)}
    </>}
    {!!error && <Text accessibilityRole="alert" style={{ color:colors.danger }}>{error}</Text>}
    {!!notice && <Text accessibilityLiveRegion="polite" style={{ color:colors.success }}>{notice}</Text>}
  </View>;
}

const createStyles = c => StyleSheet.create({
  fields:{ width:'100%', gap:14, alignSelf:'center' },
  contactFields:{ flexDirection:'row', flexWrap:'wrap', gap:14 },
  contact:{ flexGrow:1, flexBasis:210 },
  street:{ width:'100%' },
  group:{ gap:6, minWidth:0 },
  row:{ flexDirection:'row', alignItems:'center', flexWrap:'wrap', gap:10 },
  title:{ fontSize:17, color:c.accent, fontWeight:'800', flex:1 },
  label:{ fontSize:15, fontWeight:'700', color:c.text },
  copy:{ fontSize:15, lineHeight:22, color:c.textSecondary },
  input:{ borderWidth:1, borderColor:c.borderStrong, backgroundColor:c.background, borderRadius:10,
    minWidth:0, minHeight:46, paddingHorizontal:12, paddingVertical:10, color:c.text, fontSize:16 },
  card:{ padding:16, borderWidth:1, borderColor:c.border, borderRadius:15, gap:8, backgroundColor:c.surface },
  addressActions:{ borderTopWidth:1, borderTopColor:c.border, gap:8, marginTop:4 },
  action:{ minHeight:44, minWidth:44, flexDirection:'row', gap:6, paddingHorizontal:4, alignItems:'center', justifyContent:'center' },
  remove:{ marginLeft:'auto' },
  primary:{ borderRadius:12, backgroundColor:c.action, paddingHorizontal:18, minHeight:48 },
  link:{ fontWeight:'700', color:c.accent, fontSize:15 },
});
