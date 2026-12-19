import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, Text, TextInput, View } from 'react-native';
import { Banknote, CheckCircle2, Circle, CreditCard, Landmark, Smartphone, Wallet } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { paymentSettings, paymentMethods, type Method, type PaymentChoice, type PaymentSettings as Data } from '../services/paymentSettings';
import { borderRadius, buttonLabelAlignment, spacing, typography, useThemeColors } from '../theme/theme';
import { PressableScale } from './PressableScale';
import { SettingsCard, SettingsGroup } from './SettingsLayout';
import SurfaceDialog from './SurfaceDialog';

const choices = [
  ['cod', Banknote], ['upi', Smartphone], ['card', CreditCard], ['netbanking', Landmark], ['online', Wallet],
] as const;
const titles = { none: 'Set up payouts', pending: 'Waiting for review', approved: 'Account approved', rejected: 'Needs attention' };

export function PaymentSettings({ grower }: { grower: boolean }) {
  const theme = useThemeColors();
  const router = useRouter();
  const [data, setData] = useState<Data>();
  const [method, setMethod] = useState<Method>('cod');
  const [account, setAccount] = useState('');
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState<'replace' | 'remove'>();
  const [reload, setReload] = useState(0);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    void paymentSettings(undefined, controller.signal).then(result => {
      if (controller.signal.aborted) return;
      setData(result);
      setMethod(result.method);
    }).catch(failure => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [reload]);

  const save = async (change: PaymentChoice) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      const result = await paymentSettings(change);
      setData(result);
      setMethod(result.method);
      setAccount('');
      setEditing(false);
      setSuccess('method' in change ? 'Payment preference saved.' : change.account_id ? 'Account sent for review.' : 'Account removed.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save changes. Try again.');
    } finally {
      inFlight.current = false;
      setBusy(false);
      setConfirm(undefined);
    }
  };

  const copy = [typography.bodySmall, { color: theme.textSecondary }];
  const title = [typography.h2, { color: theme.text }];
  const button = (label: string, onPress: () => void, disabled = false, kind: 'primary' | 'secondary' | 'danger' = 'primary') =>
    <PressableScale accessibilityRole="button" disabled={disabled || busy} onPress={onPress}
      style={[styles.button, { backgroundColor: kind === 'primary' ? theme.action : theme.surface,
        borderColor: kind === 'primary' ? theme.action : kind === 'danger' ? theme.danger : theme.borderStrong, opacity: disabled || busy ? 0.55 : 1 }]}>
      <Text style={[styles.label, { color: kind === 'primary' ? theme.actionText : kind === 'danger' ? theme.danger : theme.text }]}>{label}</Text>
    </PressableScale>;
  const result = error || success ? <Text accessibilityLiveRegion="polite" style={[typography.body, { color: error ? theme.danger : theme.successDark }]}>{error || success}</Text> : null;
  if (!data) return error ? <View style={styles.stack}>{result}{button('Try again', () => setReload(n => n + 1))}</View>
    : <ActivityIndicator color={theme.accent} accessibilityLabel="Loading payment settings" />;

  if (!grower) return <View style={styles.stack}>
    <Text style={copy}>Choose a default. You can change it at checkout.</Text>
    <SettingsCard>
      <View accessibilityRole="radiogroup" accessibilityLabel="Preferred payment method">
        {choices.map(([value, Icon], index) => {
          const checked = value === method;
          const Selector = checked ? CheckCircle2 : Circle;
          return <PressableScale key={value} accessibilityRole="radio" accessibilityLabel={paymentMethods[value]}
            accessibilityState={{ checked }} aria-checked={checked} disabled={busy}
            onPress={() => { setMethod(value); setError(''); setSuccess(''); }}
            style={[styles.row, { borderTopWidth: index ? 1 : 0, borderTopColor: theme.border }]}>
            <Icon color={checked ? theme.accent : theme.textSecondary} size={20} />
            <Text style={[styles.choice, { color: theme.text }]}>{paymentMethods[value]}</Text>
            <Selector color={checked ? theme.successDark : theme.borderStrong} size={21} />
          </PressableScale>;
        })}
      </View>
    </SettingsCard>
    <Text style={copy}>{!data.online_available ? 'Only cash on delivery is available now. You can save an online method for later.'
      : Platform.OS !== 'web' ? 'Online checkout is available on the HyGrow website for eligible orders.'
      : 'Online checkout is available when every grower in the order has an approved payout account.'}</Text>
    <Text style={copy}>HyGrow saves your choice. Enter payment details only in Razorpay.</Text>
    {result}
    {button(busy ? 'Saving…' : 'Save preference', () => void save({ method }), data.method === method)}
  </View>;

  const payout = data.payout;
  const linked = payout.status !== 'none';
  function submit() {
    if (!/^acc_[A-Za-z0-9]{14}$/.test(account.trim())) {
      setSuccess('');
      setError('Enter the linked account ID starting with acc_ followed by 14 letters or digits.');
    } else if (linked) setConfirm('replace');
    else void save({ account_id: account.trim() });
  }
  return <View style={styles.stack}>
    <SettingsCard style={styles.inset}>
      <View style={styles.split}>
        <View style={styles.share}><Text style={[styles.percent, { color: theme.successDark }]}>80%</Text><Text style={copy}>Your share</Text></View>
        <View style={styles.share}><Text style={[styles.percent, { color: theme.text }]}>20%</Text><Text style={copy}>HyGrow</Text></View>
      </View>
      <Text style={copy}>For a ₹500 order, your share is ₹400. HyGrow keeps ₹100 for site maintenance and delivery handling. Cash orders are settled manually.</Text>
    </SettingsCard>
    <SettingsGroup title="Online payouts">
      <View style={styles.inset}>
        <Text style={title}>{titles[payout.status]}</Text>
        {linked && <Text style={[typography.body, { color: theme.text }]}>Razorpay Route · {payout.account_hint}</Text>}
        {payout.status === 'pending' && <Text style={copy}>HyGrow will check that this account belongs to you before enabling online payments.</Text>}
        {payout.status === 'rejected' && <Text style={[copy, { color: theme.danger }]}>{payout.reason || 'Check the account ID and submit again.'}</Text>}
        {!data.online_available && <Text style={copy}>Online payments are currently off. You can still sell with cash on delivery.</Text>}
        {(!linked || editing) ? <>
          <Text style={copy}>Ask HyGrow to set up a Razorpay Route linked account with your verified email. Complete the bank checks with Razorpay, then enter the ID HyGrow gives you.</Text>
          <PressableScale accessibilityRole="button" onPress={() => router.push('/contact-team')} style={styles.help}>
            <Text style={[styles.label, { color: theme.accent }]}>Contact HyGrow about payouts</Text>
          </PressableScale>
          <Text style={[styles.choice, { color: theme.text }]}>Linked account ID</Text>
          <TextInput value={account} autoCapitalize="none" autoCorrect={false} editable={!busy} maxLength={24}
            accessibilityLabel="Linked account ID" placeholder="acc_…" placeholderTextColor={theme.textMuted}
            onChangeText={value => { setAccount(value); setError(''); setSuccess(''); }}
            style={[styles.input, { backgroundColor: theme.background, borderColor: theme.borderStrong, color: theme.text }]} />
          <Text style={copy}>Never enter your bank account number, PIN or OTP here.</Text>
          {button(busy ? 'Saving…' : 'Submit for review', submit, !account.trim())}
          {editing && button('Cancel', () => { setAccount(''); setEditing(false); setError(''); }, false, 'secondary')}
        </> : <>
          {button('Change account', () => { setEditing(true); setSuccess(''); }, false, 'secondary')}
          {button('Remove account', () => setConfirm('remove'), false, 'danger')}
        </>}
        {result}
      </View>
    </SettingsGroup>
    {confirm && <SurfaceDialog title={confirm === 'remove' ? 'Remove payout account?' : 'Replace payout account?'} onClose={() => { if (!busy) setConfirm(undefined); }}>
      <Text style={copy}>New online payments will stop until a linked account is approved. Existing orders keep their original payout details.</Text>
      {button('Cancel', () => setConfirm(undefined), false, 'secondary')}
      {button(confirm === 'remove' ? 'Remove account' : 'Replace and submit', () => void save({ account_id: confirm === 'remove' ? null : account.trim() }), false, 'danger')}
    </SurfaceDialog>}
  </View>;
}

const styles = StyleSheet.create({
  stack: { gap: spacing.md, width: '100%', maxWidth: 640, alignSelf: 'center' },
  inset: { padding: spacing.md, gap: spacing.sm },
  row: { padding: spacing.md, flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 58 },
  choice: { ...typography.body, fontWeight: '600', flexGrow: 1, flexShrink: 1 },
  button: { minHeight: 46, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderRadius: borderRadius.md, padding: spacing.sm },
  label: { ...typography.body, ...buttonLabelAlignment, fontWeight: '700' },
  help: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  input: { ...typography.body, minHeight: 48, borderWidth: 1, borderRadius: borderRadius.md, paddingHorizontal: spacing.md },
  percent: { ...typography.display, fontSize: 32, lineHeight: 39 },
  split: { flexDirection: 'row', gap: spacing.md },
  share: { flex: 1, gap: 3 },
});
