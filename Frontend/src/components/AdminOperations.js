import { useMemo, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { Banknote, ChevronRight, CircleAlert, Clock, Landmark, Package } from 'lucide-react-native';
import { captureAuthSession, fetchWithAuth } from '../services/authHeaders';
import { formatPaise, reviewRequest } from '../utils/adminManagement';
import { borderRadius, spacing, typography, useThemeColors } from '../theme/theme';
import { PressableScale } from './PressableScale';
import SurfaceDialog from './SurfaceDialog';

export function AdminOverview({ data, compact, switchSection }) {
  const colors = useThemeColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { count, growerPaise, platformPaise } = data.delivered;
  const queues = [
    [CircleAlert, 'Transfer issues', 'Failed or reversed', data.issues, 'orders', 'issues'],
    [Landmark, 'Payout requests', 'Check grower accounts', data.reviews, 'payouts', 'pending'],
    [Banknote, 'Cash to reconcile', formatPaise(data.cashPaise) + ' on delivered orders', data.cashDue, 'orders', 'cash_due'],
    [Clock, 'Waiting over 24 hours', 'Orders awaiting confirmation', data.delayed, 'orders', 'delayed'],
    [Package, 'Open orders', 'Awaiting confirmation or delivery', data.open, 'orders', 'open'],
  ];
  const totals = (name, amount, total) => <View style={styles.line}>
    <Text style={[styles.body, total && styles.bold]}>{name}</Text>
    <Text style={[styles.amount, total && styles.bold]}>{formatPaise(amount)}</Text>
  </View>;
  return <View style={[styles.overview, !compact && styles.horizontal]}>
    <View style={[styles.section, !compact && styles.column]}>
      <Text accessibilityRole="header" aria-level={2} style={styles.heading}>Work queue</Text>
      <View style={styles.list}>
        {queues.map(([Icon, name, hint, amount, section, filter], i) =>
          <PressableScale key={filter} accessibilityRole="button" accessibilityLabel={name + ', ' + amount}
            style={[styles.queue, i > 0 && styles.divider]} onPress={() => switchSection(section, filter)}>
            <Icon size={20} color={amount && filter === 'issues' ? colors.danger : colors.accent} />
            <View style={styles.copy}>
              <Text style={styles.bold}>{name}</Text>
              <Text style={styles.secondary}>{hint}</Text>
            </View>
            <Text style={[styles.amount, { color: amount && filter === 'issues' ? colors.danger : colors.text }]}>{amount}</Text>
            <ChevronRight size={17} color={colors.textSecondary} />
          </PressableScale>)}
      </View>
    </View>
    <View style={[styles.section, !compact && styles.column]}>
      <Text accessibilityRole="header" aria-level={2} style={styles.heading}>Deliveries in the last 7 days</Text>
      <View style={[styles.list, styles.ledger]}>
        <Text style={styles.secondary}>{count} {count === 1 ? 'order' : 'orders'} with a recorded split</Text>
        {totals('Growers · 80%', growerPaise)}
        {totals('HyGrow · 20%', platformPaise)}
        <View style={[styles.divider, styles.summary]}>{totals('Gross sales', growerPaise + platformPaise, true)}</View>
        <Text style={styles.secondary}>Before payment fees. Sales include cash still to reconcile.</Text>
        <View style={[styles.divider, styles.gateway]}>
          <View style={[styles.dot, { backgroundColor: data.onlineAvailable ? colors.success : colors.warning }]} />
          <Text style={styles.bold}>{data.onlineAvailable ? 'Online checkout enabled' : 'Online checkout off'}</Text>
        </View>
        <Text style={styles.secondary}>{data.onlineAvailable
          ? 'Only approved grower accounts can receive online orders.'
          : 'Check the platform’s Razorpay Route setup before accepting online payments.'}</Text>
      </View>
    </View>
  </View>;
}

export function TransferReview({ item, adminId, onRefresh }) {
  const colors = useThemeColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function check() {
    const current = captureAuthSession(adminId);
    if (!current() || busy) return;
    setBusy(true);
    setError('');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);
    try {
      const response = await fetchWithAuth('/api/account/admin/orders/' + encodeURIComponent(item.id) + '/refresh-transfer',
        { method: 'POST', signal: controller.signal });
      if (response.status !== 204) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.message || 'Unable to check the transfer. Try again.');
      }
      if (current()) onRefresh();
    } catch (err) {
      if (current()) setError(controller.signal.aborted ? 'Request timed out. Try again.' : err.message);
    } finally {
      clearTimeout(timeout);
      setBusy(false);
    }
  }
  return <View style={styles.transfer}>
    <View style={styles.copy}>
      <Text selectable style={styles.bold}>Razorpay · {item.transferId}</Text>
      <Text style={styles.secondary}>{item.transferCheckedAt ? 'Checked ' + new Date(item.transferCheckedAt).toLocaleString() : 'Awaiting a status check'}</Text>
      {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
    </View>
    <PressableScale accessibilityRole="button" style={styles.button} onPress={check} disabled={busy}>
      <Text style={styles.bold}>{busy ? 'Checking…' : 'Check transfer'}</Text>
    </PressableScale>
  </View>;
}

export function AdminDecision({ adminId, item, action, onCancel, onSaved }) {
  const colors = useThemeColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [saving, setSaving] = useState(false);
  const [input, setInput] = useState('');
  const [error, setError] = useState('');
  const cash = action === 'cash';
  const approve = action === 'approved';
  const revoke = action === 'rejected' && item.status === 'approved';
  const title = cash ? 'Reconcile cash' : approve ? 'Approve payout account' : revoke ? 'Revoke payout access' : 'Decline payout request';
  const payload = reviewRequest(item, action, input);
  const disabled = saving || !payload;

  async function confirm() {
    if (disabled) return;
    const current = captureAuthSession(adminId);
    if (!current()) return setError('Sign in again to record this decision.');
    const path = cash ? '/orders/' + encodeURIComponent(item.id) + '/reconcile' : '/accounts/' + encodeURIComponent(item.id) + '/payout';
    setSaving(true);
    setError('');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);
    try {
      const response = await fetchWithAuth('/api/account/admin' + path, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: controller.signal,
      });
      if (response.status !== 204) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.message || 'Could not record this decision. Refresh to check its status.');
      }
      if (current()) onSaved(cash ? 'Cash reconciliation recorded.' : approve ? 'Payout account approved.' :
        revoke ? 'Payout access revoked.' : 'Payout request declined.');
    } catch (err) {
      if (current()) setError(controller.signal.aborted ? 'Request timed out. Refresh to check its status.' : err.message);
    } finally {
      clearTimeout(timeout);
      setSaving(false);
    }
  }
  return <SurfaceDialog title={title} keyboardAware onClose={() => { if (!saving) onCancel(); }}>
    <Text style={styles.bold}>{item.account.name}</Text>
    {cash ? <>
      <Text style={styles.secondary}>Order #{item.id.slice(0, 8).toUpperCase()} · {item.title}</Text>
      <Text style={styles.body}>Confirm the full {formatPaise(item.growerPaise + item.platformPaise)} was collected and both shares were settled.</Text>
      <View style={styles.line}><Text style={styles.body}>Grower</Text><Text style={styles.amount}>{formatPaise(item.growerPaise)}</Text></View>
      <View style={styles.line}><Text style={styles.body}>HyGrow</Text><Text style={styles.amount}>{formatPaise(item.platformPaise)}</Text></View>
      <Text style={styles.secondary}>This records a completed cash settlement. No money moves in HyGrow.</Text>
    </> : <>
      <Text style={styles.secondary}>{item.account.email} · {item.hint}</Text>
      <Text style={styles.body}>{approve
        ? 'In Razorpay, confirm this grower owns the linked account, KYC is complete and Route is active. Paste the ID from that dashboard.'
        : (revoke ? 'This stops new online sales for this grower. ' : '') + 'Give the grower a reason. Leave out bank details and account IDs.'}</Text>
      <TextInput value={input} autoCorrect={false} autoCapitalize="none" maxLength={approve ? 50 : 300}
        multiline={!approve} onChangeText={value => { setInput(value); setError(''); }} editable={!saving}
        placeholderTextColor={colors.textMuted} placeholder={approve ? 'Linked account ID' : 'Reason for the grower'}
        accessibilityLabel={approve ? 'Linked account ID' : 'Reason for the grower'}
        style={[styles.field, !approve && styles.reason]} />
      {approve && !!input && !payload && <Text style={styles.error}>Enter the complete ID ending in {item.hint.slice(-4)}.</Text>}
    </>}
    {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
    <View style={styles.actions}>
      <PressableScale accessibilityRole="button" disabled={saving} onPress={onCancel} style={styles.button}>
        <Text style={styles.bold}>Cancel</Text>
      </PressableScale>
      <PressableScale accessibilityRole="button" disabled={disabled} accessibilityState={{ disabled, busy: saving }}
        style={[styles.button, cash || approve ? styles.primary : styles.danger, disabled && styles.disabled]} onPress={confirm}>
        <Text style={[styles.bold, cash || approve ? styles.primaryText : styles.error]}>{saving ? 'Saving…' :
          cash ? 'Record settlement' : approve ? 'Verify and approve' : revoke ? 'Revoke access' : 'Decline request'}</Text>
      </PressableScale>
    </View>
  </SurfaceDialog>;
}

const createStyles = c => StyleSheet.create({
  overview: { gap: spacing.lg, marginBottom: spacing.sm },
  horizontal: { flexDirection: 'row' },
  section: { minWidth: 0, gap: spacing.sm },
  column: { flex: 1 },
  heading: { ...typography.h2, color: c.text },
  list: { borderWidth: 1, borderRadius: borderRadius.lg, borderColor: c.border, backgroundColor: c.surface },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, flexWrap: 'wrap' },
  queue: { flexDirection: 'row', gap: spacing.md, alignItems: 'center', paddingVertical: 12, paddingHorizontal: spacing.md },
  copy: { flex: 1, minWidth: 0, gap: 2 },
  body: { ...typography.body, color: c.text },
  secondary: { ...typography.bodySmall, lineHeight: 18, color: c.textSecondary },
  bold: { ...typography.body, fontWeight: '700', color: c.text },
  amount: { ...typography.h3, color: c.text, fontVariant: ['tabular-nums'] },
  ledger: { gap: spacing.md, padding: spacing.lg, flexGrow: 1, justifyContent: 'center' },
  divider: { borderTopWidth: 1, borderTopColor: c.border },
  summary: { paddingTop: spacing.md },
  gateway: { paddingTop: spacing.lg, flexDirection: 'row', gap: spacing.sm, alignItems: 'center' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  field: { ...typography.body, color: c.text, borderRadius: borderRadius.md, minHeight: 46, borderWidth: 1, borderColor: c.borderStrong, padding: spacing.sm },
  transfer: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, paddingBottom: spacing.md },
  reason: { minHeight: 90, textAlignVertical: 'top' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, justifyContent: 'center', paddingTop: spacing.sm },
  button: { borderWidth: 1, borderColor: c.borderStrong, borderRadius: borderRadius.md, minHeight: 44,
    alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.md },
  primary: { backgroundColor: c.action, borderColor: c.action },
  primaryText: { color: c.actionText },
  error: { ...typography.body, color: c.danger },
  danger: { borderColor: c.danger },
  disabled: { opacity: 0.55 },
});
