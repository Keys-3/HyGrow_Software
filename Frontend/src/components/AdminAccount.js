import { useMemo, useState } from 'react';
import { useIsFocused } from 'expo-router';
import { ActivityIndicator, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Bot, Boxes, ChartNoAxesCombined, Cpu, Gauge, MapPin, Package, RefreshCw, Sprout, Store, UserRound } from 'lucide-react-native';
import { useAdminRead } from '../hooks/useAdminRead';
import { captureAuthSession, fetchWithAuth } from '../services/authHeaders';
import { accountRole, managementLabel } from '../utils/adminManagement';
import { borderRadius, spacing, typography, useThemeColors } from '../theme/theme';
import { PageScrollView } from './layout/PageScrollView';
import { SettingsGroup, SettingsHeading, SettingsRow } from './SettingsLayout';
import { PressableScale } from './PressableScale';
import SurfaceDialog from './SurfaceDialog';
import { DeliveryAddresses } from './DeliveryAddresses';

const growerLinks = [
  ['Dashboard', '/dashboard', Gauge], ['Manage devices', '/manage-devices', Cpu],
  ['Plant Logs', '/plants', Sprout], ['Analytics', '/analytics', ChartNoAxesCombined],
  ['Inventory', '/inventory', Boxes], ['Market listings', '/inventory/listed', Store],
  ['AI Tools', '/ai', Bot],
];
const actions = {
  revoke: ['Sign out all sessions', 'All current sessions will end. The account can sign in again.'],
  suspend: ['Suspend access', 'This ends all sessions and blocks new sign-ins. Saved records and open orders will remain.'],
  restore: ['Restore access', 'This account will be able to sign in again. Previous sessions stay signed out.'],
};

function AccessConfirmation({ action, account, adminId, revision, styles, onCancel, onSaved }) {
  const [label, description] = actions[action];
  const [reason, setReason] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const disabled = !reason || saving;
  async function confirm() {
    if (disabled) return;
    const current = captureAuthSession(adminId);
    if (!current()) return setError('Sign in again to manage this account.');
    setSaving(true);
    setError('');
    try {
      const response = await fetchWithAuth('/api/account/admin/accounts/' + encodeURIComponent(account.uid) + '/access', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, revision, reason }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.message || 'Could not update access. Refresh and try again.');
      }
      if (current()) onSaved();
    } catch (err) {
      if (current()) setError(err.message);
    } finally {
      setSaving(false);
    }
  }
  return <SurfaceDialog title={label + '?'} onClose={() => { if (!saving) onCancel(); }}>
    <Text style={styles.name}>{account.name}</Text>
    <Text style={styles.copy}>{account.email}</Text>
    <Text style={styles.copy}>{description}</Text>
    {account.role === 'farmer' && action !== 'revoke' &&
      <Text style={styles.copy}>{action === 'suspend' ? 'Published listings will be hidden.' : 'Published listings with stock will be visible again.'}</Text>}
    <Text style={styles.label}>Reason</Text>
    <View style={styles.actions}>
      {['security', 'support', 'policy'].map(value => <PressableScale key={value} accessibilityRole="radio"
        accessibilityState={{ checked: reason === value }} disabled={saving} onPress={() => setReason(value)}
        style={[styles.button, value === reason && styles.chosen]}>
        <Text style={styles.text}>{managementLabel(value)}</Text>
      </PressableScale>)}
    </View>
    {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
    <View style={styles.actions}>
      <PressableScale accessibilityRole="button" disabled={saving} style={styles.button} onPress={onCancel}>
        <Text style={styles.text}>Cancel</Text>
      </PressableScale>
      <PressableScale accessibilityRole="button" disabled={disabled} accessibilityState={{ disabled, busy: saving }}
        style={[styles.button, action === 'restore' ? styles.chosen : styles.danger, disabled && styles.disabled]} onPress={confirm}>
        <Text style={[styles.text, action !== 'restore' && styles.error]}>{saving ? 'Saving…' : label}</Text>
      </PressableScale>
    </View>
  </SurfaceDialog>;
}

function AdminAddresses({ adminId, account, onBack, styles }) {
  const path = '/accounts/' + encodeURIComponent(account.uid) + '/addresses';
  const { data, loading, error, retry } = useAdminRead(adminId, path);
  const [saved, setSaved] = useState(null);
  async function save(user, addresses) {
    const current = captureAuthSession(adminId);
    if (!current() || user.uid !== account.uid) throw new Error('Reopen this account to update its addresses.');
    const response = await fetchWithAuth('/api/account/admin' + path, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ addresses, revision: user.addressBookRevision }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.message || 'Could not save delivery addresses.');
    if (!current() || body.account?.uid !== account.uid) throw new Error('Your account session changed.');
    setSaved(body.account);
  }
  return <PageScrollView>
    <SettingsHeading title="Delivery addresses" description={account.name + ' · ' + account.email} backLabel="Account" onBack={onBack} />
    {loading && <ActivityIndicator accessibilityLabel="Loading delivery addresses" />}
    {!!error && <View style={styles.identity}>
      <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
      <PressableScale accessibilityRole="button" onPress={retry} style={styles.button}><Text style={styles.text}>Try again</Text></PressableScale>
    </View>}
    {data && <DeliveryAddresses user={saved ?? data.account} onSave={save} />}
  </PageScrollView>;
}

export function AdminAccount({ adminId, uid, onBack, openWorkspace }) {
  const focused = useIsFocused();
  const { width, fontScale } = useWindowDimensions();
  const wide = width / fontScale >= 1024;
  const colors = useThemeColors();
  const styles = useMemo(() => createStyles(colors, wide), [colors, wide]);
  const [action, setAction] = useState(null);
  const [addressBook, setAddressBook] = useState(null);
  const [notice, setNotice] = useState('');
  const { data, loading, retry, error } = useAdminRead(adminId, focused ? '/accounts/' + encodeURIComponent(uid) + '/settings' : null);
  const account = data?.account;
  const access = data?.access;
  const links = [
    ['Profile and preferences', '/settings', UserRound],
    ['Orders', '/orders', Package],
    ...(account?.role === 'farmer' ? growerLinks : []),
  ];
  const accessButton = key => <PressableScale accessibilityRole="button"
    style={[styles.button, key === 'suspend' && styles.danger]} onPress={() => { setNotice(''); setAction(key); }}>
    <Text style={[styles.text, key === 'suspend' && styles.error]}>{actions[key][0]}</Text>
  </PressableScale>;
  if (addressBook) return <AdminAddresses adminId={adminId} account={addressBook} styles={styles} onBack={() => setAddressBook(null)} />;
  return <PageScrollView testID="management-account">
    <SettingsHeading title={account?.name || 'Account'} backLabel="Management" onBack={onBack} actions={
      <PressableScale accessibilityRole="button" accessibilityLabel="Refresh account" onPress={retry} disabled={loading} style={styles.refresh}>
        <RefreshCw size={19} color={colors.accent} />
      </PressableScale>} />
    {loading && <ActivityIndicator color={colors.accent} accessibilityLabel="Loading account" />}
    {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
    {!!notice && <Text accessibilityLiveRegion="polite" style={styles.notice}>{notice}</Text>}
    {account && <>
      <View style={styles.identity}>
        <Text style={styles.name}>{accountRole(account.role)} · {account.email}</Text>
        <Text selectable style={styles.copy}>{account.uid}</Text>
      </View>
      <View style={styles.columns}>
        <View style={styles.panel}>
          <SettingsGroup title="Sign-in and access">
            {access ? <>
              <SettingsRow first title="Account access">
                <Text style={[styles.text, access.suspendedAt ? styles.error : styles.success]}>{access.suspendedAt ? 'Suspended' : 'Active'}</Text>
              </SettingsRow>
              <SettingsRow title="Email">{access.verified ? 'Verified' : 'Unverified'}</SettingsRow>
              <SettingsRow title="Sign-in methods">{[access.passwordEnabled && 'Password', access.googleLinked && 'Google'].filter(Boolean).join(' · ')}</SettingsRow>
              <SettingsRow title="Active sessions">{access.sessions}</SettingsRow>
              <View style={styles.accessActions}>
                {!access.suspendedAt && access.sessions > 0 && accessButton('revoke')}
                {accessButton(access.suspendedAt ? 'restore' : 'suspend')}
              </View>
            </> : <SettingsRow first title="Access controls unavailable" description="Refresh after updating the API." />}
          </SettingsGroup>
        </View>
        <View style={styles.panel}>
          <SettingsGroup title="Manage records">
            {links.map(([title, href, icon], index) => <SettingsRow key={href} first={index === 0} title={title} icon={icon}
              onPress={() => openWorkspace({ ...account, sensors: data.preferences?.sensors }, href)} />)}
            {account.role === 'customer' && <SettingsRow title="Delivery addresses" icon={MapPin}
              onPress={() => setAddressBook(account)} />}
          </SettingsGroup>
        </View>
      </View>
      {action && access && <AccessConfirmation action={action} revision={access.revision} account={account} adminId={adminId}
        styles={styles} onCancel={() => setAction(null)} onSaved={() => {
          setNotice(action === 'revoke' ? 'Sessions signed out.' : action === 'restore' ? 'Access restored.' : 'Access suspended.');
          setAction(null);
          retry();
        }} />}
    </>}
  </PageScrollView>;
}

const createStyles = (c, wide) => StyleSheet.create({
  columns: { flexDirection: wide ? 'row' : 'column', gap: spacing.lg, alignItems: wide ? 'flex-start' : 'stretch' },
  panel: { flex: wide ? 1 : undefined, minWidth: 0 },
  identity: { gap: spacing.xs, marginBottom: spacing.lg },
  name: { ...typography.h3, color: c.text },
  copy: { ...typography.body, color: c.textSecondary },
  label: { ...typography.h4, color: c.text, marginTop: spacing.sm },
  text: { ...typography.bodySmall, fontWeight: '700', color: c.text },
  actions: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap', marginBottom: spacing.sm },
  accessActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, padding: spacing.md, borderTopWidth: 1, borderColor: c.border },
  refresh: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  button: { minHeight: 44, paddingHorizontal: 14, paddingVertical: spacing.sm, justifyContent: 'center',
    borderWidth: 1, borderColor: c.border, borderRadius: borderRadius.md, backgroundColor: c.surface },
  chosen: { borderColor: c.accent, backgroundColor: c.activeTint },
  disabled: { opacity: 0.5 },
  danger: { borderColor: c.dangerBorder },
  error: { color: c.danger },
  success: { color: c.success },
  notice: { ...typography.body, color: c.success, marginBottom: spacing.md },
});
