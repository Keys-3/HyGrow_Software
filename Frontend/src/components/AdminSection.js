import { usePathname, useRouter } from 'expo-router';
import { Component, useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Modal, Platform, ScrollView, StyleSheet, Switch, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { ChevronDown, RefreshCw, Users, X } from 'lucide-react-native';
import { fetchWithAuth, captureAuthSession } from '../services/authHeaders';
import { borderRadius, spacing, typography, useThemeColors } from '../theme/theme';
import { CommercePageHeader, CommerceToolbar } from './CommercePage';
import { PageScrollView } from './layout/PageScrollView';
import { AccountWorkspaceContext } from './AccountWorkspace';
import { PressableScale } from './PressableScale';
import { normalizeSensorPreferences, SENSOR_CHANNELS } from '../utils/sensorPreferences';
import { SettingsGroup, SettingsRow } from './SettingsLayout';
import { DeviceCropPhoto } from './DeviceCropPhoto';
import { renameOwnedDevice } from '../services/ownedDevices';

const sectionInfo = {
  dashboard: ['Dashboard', 'Choose a farmer to view their devices and latest readings.', 'Farmer'],
  devices: ['Devices', 'Choose a farmer to view their paired devices.', 'Farmer'],
  plants: ['Plant Logs', 'Choose a farmer to view their crop cycles and saved logs.', 'Farmer'],
  inventory: ['Inventory', 'Choose a farmer to view their stock and listing status.', 'Farmer'],
  market: ['Marketplace', 'Choose an account to view its listings or purchases.', 'Account'],
  orders: ['Orders', 'Choose a farmer or customer to view their orders.', 'Account'],
  ai: ['AI Tools', 'Choose a farmer to view their recent AI conversations.', 'Farmer'],
  settings: ['Settings', 'Choose an account to view its profile.', 'Account'],
};

export const adminSections = {
  dashboard: 'dashboard', 'manage-devices': 'devices', 'manage-devices/[deviceId]': 'devices',
  'device-thresholds': 'devices', plants: 'plants', 'plant-log': 'plants', analytics: 'plants',
  'plant-start': 'plants', 'plant-photo': 'plants', inventory: 'inventory', market: 'market',
  orders: 'orders', ai: 'ai', settings: 'settings',
};

const panelProps = Platform.OS === 'web' ? { dataSet: { hygrowPanel: 'true' } } : {};
const orderFilters = [
  { key: 'all', label: 'All' }, { key: 'pending', label: 'Pending' },
  { key: 'confirmed', label: 'Confirmed' }, { key: 'processing', label: 'Processing' },
  { key: 'out_for_delivery', label: 'Out for delivery' }, { key: 'delivered', label: 'Delivered' },
  { key: 'cancelled', label: 'Cancelled' },
];

function useAdminRead(adminId, path) {
  const [revision, setRevision] = useState(0);
  const [request, setRequest] = useState(null);
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    const stillSignedIn = captureAuthSession(adminId);
    if (!stillSignedIn()) {
      setRequest({ path, revision, error: 'Your admin session is unavailable. Sign in again to continue.' });
      return;
    }
    const timeout = setTimeout(() => {
      controller.abort();
      if (stillSignedIn()) setRequest({ path, revision, error: 'The request timed out. Try again.' });
    }, 15000);
    async function load() {
      try {
        const response = await fetchWithAuth('/api/account/admin' + path, { signal: controller.signal });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) {
          const message = response.status === 404 && path.startsWith('/accounts?')
            ? 'This backend does not expose the admin account directory yet.'
            : body.message || 'Could not load this admin view.';
          throw new Error(message);
        }
        if (path.startsWith('/accounts?') ? !Array.isArray(body.accounts) : !body.account?.uid) {
          throw new Error('The server returned an incomplete account response. Try again.');
        }
        if (!controller.signal.aborted && stillSignedIn()) setRequest({ path, revision, data: body });
      } catch (error) {
        if (!controller.signal.aborted && stillSignedIn()) setRequest({ path, revision, error: error.message });
      } finally {
        clearTimeout(timeout);
      }
    }
    void load();
    return () => { clearTimeout(timeout); controller.abort(); };
  }, [adminId, path, revision]);
  const current = request?.path === path && request?.revision === revision ? request : null;
  const retry = useCallback(() => setRevision(value => value + 1), []);
  return { ...current, loading: Boolean(path && !current), retry };
}

function dateLabel(value) {
  if (value == null) return '';
  // A civil crop date has no timezone and must stay on the saved day.
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString() : '';
}

const roleLabel = role => role === 'farmer' ? 'Farmer' : 'Customer';
const money = value => Number.isFinite(value) ? '₹' + value.toFixed(2) : '';
const detail = (...items) => items.filter(Boolean).join(' · ');

function RecordCard({ styles, title, subtitle, image, children, onPress, selected }) {
  const content = <><View style={styles.recordHeading}>{image}<View style={styles.recordCopy}>
    <Text style={styles.recordTitle}>{title}</Text>
    {!!subtitle && <Text style={styles.secondary}>{subtitle}</Text>}</View></View>{children}</>;
  if (onPress) return <PressableScale accessibilityRole="button" accessibilityState={{ selected }}
    style={[styles.record, selected && styles.selected]} {...(Platform.OS === 'web' && { 'aria-pressed': Boolean(selected), dataSet: { hygrowPanel: 'true' } })} onPress={onPress}>{content}</PressableScale>;
  return <View style={styles.record} {...panelProps}>{content}</View>;
}

function OrderRecords({ orders, styles }) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const query = search.trim().toLowerCase();
  const results = orders.filter(order => (filter === 'all' || order.status === filter) &&
    (!query || order.id.toLowerCase().includes(query) || order.items.some(item => item.product_name.toLowerCase().includes(query))));
  return <>
    <CommerceToolbar search={search} onSearch={setSearch} searchLabel="Search orders" filters={orderFilters}
      selected={filter} onSelect={setFilter} resultLabel={results.length + (results.length === 1 ? ' order' : ' orders')} />
    {!results.length && <Text style={styles.secondary}>{orders.length ? 'No orders match these filters.' : 'No orders yet.'}</Text>}
    {results.map(order => <RecordCard key={order.id} styles={styles} title={'Order #' + order.id.slice(0, 8).toUpperCase()}
      subtitle={detail(order.status.replaceAll('_', ' '), money(order.total_amount), dateLabel(order.created_at))}>
      {order.items.map((item, index) => <Text key={index} style={styles.secondary}>{item.product_name} · {item.quantity} {item.unit}</Text>)}
    </RecordCard>)}
  </>;
}

const profileFields = [
  ['address', 'Street address', 500], ['city', 'City', 100], ['state', 'State', 100], ['pincode', 'Postal code', 20],
];
const farmFields = [['farm_name', 'Farm name', 100], ['farm_location', 'Farm location', 200]];

function ProfileEditor({ data, workspace, styles, onSaved }) {
  const { account } = data;
  const fields = account.role === 'farmer' ? [...farmFields, ...profileFields] : profileFields;
  const [profile, setProfile] = useState(data);
  const farmer = account.role === 'farmer';
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);
  const beginEdit = () => {
    setMessage(null);
    setDraft({ name: profile.account.name, ...profile.profileDetails, preferences: {
      ...(typeof profile.preferences?.isDarkMode === 'boolean' && { isDarkMode: profile.preferences.isDarkMode }),
      ...(farmer && { sensors: normalizeSensorPreferences(profile.preferences?.sensors) }),
    } });
  };
  const save = async () => {
    if (saving || !draft) return;
    const current = captureAuthSession(workspace.actorId);
    setSaving(true);
    setMessage(null);
    try {
      const details = Object.fromEntries(fields.map(([key]) => [key, draft[key] ?? '']));
      const response = await fetchWithAuth('/api/account/admin/accounts/' + encodeURIComponent(workspace.account.id) + '/settings', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: draft.name.trim(), profileDetails: details, preferences: draft.preferences }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.message || 'Could not save profile details.');
      if (!current() || body.account?.uid !== workspace.account.id) throw new Error('Your account session changed.');
      setProfile(body);
      onSaved({ ...body.account, sensors: body.preferences?.sensors });
      setDraft(null);
      setMessage({ text: 'Profile saved.', error: false });
    } catch (error) {
      setMessage({ text: error.message, error: true });
    } finally {
      setSaving(false);
    }
  };
  const field = (key, label, maxLength) => <TextInput accessibilityLabel={label} style={styles.input}
    value={draft?.[key] ?? ''} maxLength={maxLength} editable={!saving}
    onChangeText={value => setDraft(previous => ({ ...previous, [key]: value }))} />;
  return <>
    <SettingsGroup title="Profile">
      <SettingsRow first title="Full name" description={draft ? undefined : profile.account.name} stacked={Boolean(draft)}>
        {draft ? field('name', 'Full name', 100) : null}
      </SettingsRow>
      <SettingsRow title="Email address" description={account.email} />
      <SettingsRow title="Role" description={roleLabel(account.role)} />
    </SettingsGroup>
    <SettingsGroup title={account.role === 'farmer' ? 'Address and location' : 'Delivery details'}>
      {fields.map(([key, label, maxLength], index) => (
        <SettingsRow key={key} first={index === 0} title={label}
          description={draft ? undefined : profile.profileDetails?.[key] || 'Not set'} stacked={Boolean(draft)}>
          {draft ? field(key, label, maxLength) : null}
        </SettingsRow>
      ))}
    </SettingsGroup>
    <SettingsGroup title="Preferences">
      <SettingsRow first title="Dark mode" description={draft ? undefined : profile.preferences?.isDarkMode ? 'On' : 'Off'}>
        {draft ? <Switch accessibilityLabel="Dark mode" value={Boolean(draft.preferences.isDarkMode)} disabled={saving}
          onValueChange={isDarkMode => setDraft(previous => ({ ...previous, preferences: { ...previous.preferences, isDarkMode } }))} /> : null}
      </SettingsRow>
      {farmer && Object.entries(SENSOR_CHANNELS).map(([key, label]) => <SettingsRow key={key} title={label}
        description={draft ? undefined : normalizeSensorPreferences(profile.preferences?.sensors)[key] ? 'Visible' : 'Hidden'}>
        {draft ? <Switch accessibilityLabel={'Show ' + label} value={draft.preferences.sensors[key]} disabled={saving}
          onValueChange={value => setDraft(previous => ({ ...previous, preferences: { ...previous.preferences,
            sensors: { ...previous.preferences.sensors, [key]: value } } }))} /> : null}
      </SettingsRow>)}
    </SettingsGroup>
    <View style={styles.editActions}>
      {draft ? <>
        <PressableScale accessibilityRole="button" style={styles.clear} disabled={saving} onPress={() => setDraft(null)}>
          <Text style={styles.clearText}>Cancel</Text>
        </PressableScale>
        <PressableScale accessibilityRole="button" style={styles.control} disabled={saving || !draft.name.trim()} onPress={save}>
          <Text style={styles.controlLabel}>{saving ? 'Saving…' : 'Save changes'}</Text>
        </PressableScale>
      </> : <PressableScale accessibilityRole="button" style={styles.control} onPress={beginEdit}>
        <Text style={styles.controlLabel}>Edit profile</Text>
      </PressableScale>}
    </View>
    {!!message && <Text accessibilityRole={message.error ? 'alert' : 'status'} style={message.error ? styles.error : styles.secondary}>{message.text}</Text>}
  </>;
}

function DeviceRecord({ item, workspace, styles, router }) {
  const { width, height } = useWindowDimensions();
  const [name, setName] = useState(item.name);
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const save = async () => {
    if (saving || !draft?.trim()) return;
    setSaving(true);
    setError('');
    try {
      const { device } = await renameOwnedDevice(item.deviceId, draft.trim(), workspace);
      setName(device.name);
      setDraft(null);
    } catch (error) {
      setError(error.message);
    } finally {
      setSaving(false);
    }
  };
  return <RecordCard styles={styles} title={name} image={<DeviceCropPhoto crop={item.activeCrop} wide={Platform.OS === 'web' && width >= 1200 && width >= height} />} subtitle={detail(item.activeCrop, item.lastSeenAt ? 'Last seen ' + dateLabel(item.lastSeenAt) : 'No device reports')}>
    {draft !== null && <TextInput accessibilityLabel="Device name" value={draft} onChangeText={setDraft} style={styles.input} maxLength={60} editable={!saving} />}
    <View style={styles.editActions}>
      {draft !== null ? <>
        <PressableScale accessibilityRole="button" style={styles.clear} disabled={saving} onPress={() => setDraft(null)}><Text style={styles.clearText}>Cancel</Text></PressableScale>
        <PressableScale accessibilityRole="button" style={styles.control} disabled={saving || !draft.trim()} onPress={save}><Text style={styles.controlLabel}>{saving ? 'Saving…' : 'Save name'}</Text></PressableScale>
      </> : <>
        <PressableScale accessibilityRole="button" style={styles.control} onPress={() => { setError(''); setDraft(name); }}><Text style={styles.controlLabel}>Rename</Text></PressableScale>
        {item.activeCrop && <PressableScale accessibilityRole="button" style={styles.control}
          onPress={() => router.push({ pathname: '/device-thresholds', params: { deviceId: item.deviceId } })}>
          <Text style={styles.controlLabel}>Adjust thresholds</Text>
        </PressableScale>}
      </>}
    </View>
    {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
  </RecordCard>;
}

function SectionRecords({ section, data, styles, workspace, router, onSaved, onDeleted }) {
  if (data.orders) return <OrderRecords orders={data.orders} styles={styles} />;
  if (data.inventory) return <>
    {!data.inventory.length && <Text style={styles.secondary}>{section === 'market' ? 'No published listings.' : 'No inventory batches.'}</Text>}
    {data.inventory.map(item => <RecordCard key={item.id} styles={styles} title={item.name}
      subtitle={detail(item.quantity + ' ' + item.unit, money(item.price_per_unit), item.is_listed ? 'Listed' : 'Unlisted')} />)}
  </>;
  if (data.devices) return <>
    {!data.devices.length && <Text style={styles.secondary}>No paired devices.</Text>}
    {data.devices.map(item => <DeviceRecord key={item.deviceId} item={item} styles={styles} workspace={workspace} router={router} />)}
  </>;
  if (data.conversations) return <>
    {!data.conversations.length && <Text style={styles.secondary}>No saved AI conversations.</Text>}
    {data.conversations.map(item => <RecordCard key={item.id} styles={styles} title={item.title} subtitle={dateLabel(item.updatedAt)} />)}
  </>;
  return <>
    <ProfileEditor data={data} workspace={workspace} styles={styles} onSaved={onSaved} />
    <DeleteAccount account={data.account} actorId={workspace.actorId} styles={styles} onDeleted={onDeleted} />
  </>;
}

function DeleteAccount({ account, actorId, styles, onDeleted }) {
  const [confirmation, setConfirmation] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const confirmed = confirmation?.trim().toLowerCase() === account.email.toLowerCase();
  async function remove() {
    if (!confirmed || busy) return;
    const current = captureAuthSession(actorId);
    if (!current()) {
      setError('Sign in again to delete this account.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const response = await fetchWithAuth('/api/account/admin/accounts/' + encodeURIComponent(account.uid), {
        method: 'DELETE', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: confirmation.trim() }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.message || 'Could not delete the account.');
      }
      if (current()) onDeleted();
    } catch (error) {
      if (current()) setError(error.message);
    } finally {
      setBusy(false);
    }
  }
  return <SettingsGroup title="Account deletion">
    <SettingsRow first stacked title="Delete this account"
      description="Permanently removes this account and its private records.">
      {confirmation === null ? <PressableScale accessibilityRole="button" style={styles.dangerControl}
        onPress={() => setConfirmation('')}><Text style={styles.dangerText}>Delete account…</Text></PressableScale>
        : <View style={styles.content}>
          <Text style={styles.secondary}>Enter {account.email} to confirm. This can’t be undone.</Text>
          <TextInput accessibilityLabel="Email to confirm deletion" value={confirmation} onChangeText={setConfirmation}
            editable={!busy} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" maxLength={254} style={styles.input} />
          <View style={styles.editActions}>
            <PressableScale accessibilityRole="button" style={styles.clear} disabled={busy}
              onPress={() => { setConfirmation(null); setError(''); }}><Text style={styles.clearText}>Cancel</Text></PressableScale>
            <PressableScale accessibilityRole="button" accessibilityState={{ disabled: busy || !confirmed }}
              disabled={busy || !confirmed} style={[styles.dangerControl, (busy || !confirmed) && styles.disabled]} onPress={remove}>
              <Text style={styles.dangerText}>{busy ? 'Deleting…' : 'Permanently delete account'}</Text>
            </PressableScale>
          </View>
          {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
        </View>}
    </SettingsRow>
  </SettingsGroup>;
}

class WorkspaceBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (this.state.failed) return this.props.fallback(() => this.setState({ failed: false }));
    return this.props.children;
  }
}

export function AdminSection({ adminId, section, screenName, selected, deviceSelections, onSelect, children }) {
  const theme = useThemeColors();
  const router = useRouter();
  const styles = createStyles(theme);
  const pathname = usePathname();
  const [isChoosing, setChoosing] = useState(false);
  const [search, setSearch] = useState('');
  const [notice, setNotice] = useState('');
  const [title, description, filterLabel] = sectionInfo[section];
  const inlineDirectory = !selected && ['dashboard', 'devices', 'plants', 'inventory', 'orders'].includes(section);
  const directory = useAdminRead(adminId, isChoosing || inlineDirectory
    ? '/accounts?section=' + section + '&search=' + encodeURIComponent(isChoosing ? search : '') : null);
  const editableView = Boolean(selected && (screenName === 'device-thresholds' || section === 'dashboard' ||
    section === 'inventory' || section === 'orders' || section === 'plants' || section === 'market' ||
    section === 'ai'));
  const detailPath = selected && (!editableView || section === 'ai') ? '/accounts/' + encodeURIComponent(selected.uid) + '/' + section : null;
  const result = useAdminRead(adminId, detailPath);
  const retryDetails = result.retry;
  useEffect(() => {
    if (section === 'ai' && selected && pathname === '/ai') retryDetails();
  }, [section, selected, pathname, retryDetails]);
  const workspace = useMemo(() => selected ? {
    actorId: adminId, deviceSelections, account: { id: selected.uid, name: selected.name, email: selected.email, role: selected.role, sensors: selected.sensors },
    ...(section === 'ai' && { aiHistory: {
      conversations: result.data?.conversations ?? [], loading: result.loading, error: result.error, retry: result.retry,
    } }),
  } : null, [adminId, selected, deviceSelections, section, result.data, result.loading, result.error, result.retry]);

  const choose = account => {
    setNotice('');
    onSelect(account);
    setChoosing(false);
    if (account?.uid !== selected?.uid) {
      const root = section === 'devices' ? 'manage-devices' : section;
      if (screenName !== root) router.replace('/' + root);
    }
  };
  const useDefault = !selected && (section === 'settings' || section === 'market' || section === 'ai');

  return <View style={styles.screen}>
    <View style={styles.filterBar}>
      <PressableScale accessibilityRole="button" accessibilityLabel={'Filter ' + title + ' by account'}
        accessibilityState={{ expanded: isChoosing }} {...panelProps} style={styles.control}
        onPress={() => { setSearch(''); setChoosing(true); }}>
        <Users size={17} color={theme.accent} />
        <Text numberOfLines={1} style={styles.controlLabel}>{selected ? selected.name + ' · ' + roleLabel(selected.role) : 'Default view · Choose ' + filterLabel.toLowerCase()}</Text>
        <ChevronDown size={16} color={theme.textSecondary} />
      </PressableScale>
      {!!selected && <PressableScale accessibilityRole="button" onPress={() => choose(null)} style={styles.clear}>
        <Text style={styles.clearText}>Clear filter</Text>
      </PressableScale>}
    </View>
    {!!notice && <Text accessibilityRole="status" style={styles.notice}>{notice}</Text>}
    {editableView ? (
      <AccountWorkspaceContext.Provider key={adminId + ':' + selected.uid}
        value={workspace}>
        <WorkspaceBoundary fallback={retry => <PageScrollView>
          <CommercePageHeader title={title} subtitle={'Could not open the workspace for ' + selected.name + '.'}
            actionLabel="Retry" onAction={retry} />
        </PageScrollView>}>
          <View style={styles.workspace}>{children}</View>
        </WorkspaceBoundary>
      </AccountWorkspaceContext.Provider>
    ) : useDefault ? children : <PageScrollView contentContainerStyle={styles.content} testID={'admin-section-' + section}>
      <CommercePageHeader title={title} subtitle={selected ? selected.email : description}
        meta={selected ? roleLabel(selected.role) + (section === 'market' || section === 'ai' ? ' · View only' : '') : undefined}
        actionLabel={selected ? 'Refresh' : 'Choose ' + filterLabel.toLowerCase()}
        onAction={selected ? result.retry : () => { setSearch(''); setChoosing(true); }}
        busy={result.loading} actionIcon={<RefreshCw size={16} color={theme.accent} />}>
        {section === 'dashboard' && <PressableScale accessibilityRole="button" style={styles.control} {...panelProps}
          onPress={() => router.navigate('/manage-devices')}>
          <Text style={styles.controlLabel}>Devices</Text>
        </PressableScale>}
      </CommercePageHeader>
      {result.loading && <ActivityIndicator color={theme.accent} accessibilityLabel={'Loading ' + title} />}
      {!!result.error && <Text accessibilityRole="alert" style={styles.error}>{result.error}</Text>}
      {inlineDirectory && !isChoosing && <>
        {directory.loading && <ActivityIndicator color={theme.accent} accessibilityLabel="Loading accounts" />}
        {!!directory.error && <RecordCard styles={styles} title="Retry loading accounts" subtitle={directory.error} onPress={directory.retry} />}
        {directory.data?.accounts.slice(0, 5).map(account => <RecordCard key={account.uid} styles={styles}
          title={account.name} subtitle={detail(account.email, roleLabel(account.role))} onPress={() => choose(account)} />)}
        {directory.data?.accounts.length === 0 && <Text style={styles.secondary}>No accounts available for this section.</Text>}
      </>}
      {!!result.data && <SectionRecords key={selected.uid} section={section} data={result.data}
        styles={styles} workspace={workspace} router={router} onSaved={onSelect}
        onDeleted={() => { choose(null); directory.retry(); setNotice('Account permanently deleted.'); }} />}
    </PageScrollView>}
    <Modal visible={isChoosing} transparent animationType="fade" onRequestClose={() => setChoosing(false)}>
      <View style={styles.overlay}>
        <View accessibilityViewIsModal style={styles.dialog}>
          <View style={styles.dialogHeader}>
            <Text accessibilityRole="header" style={styles.recordTitle}>Choose {filterLabel.toLowerCase()}</Text>
            <PressableScale accessibilityRole="button" accessibilityLabel="Close account filter" style={styles.close} onPress={() => setChoosing(false)}>
              <X size={20} color={theme.text} />
            </PressableScale>
          </View>
          <TextInput accessibilityLabel="Search accounts" placeholder="Search name or email" placeholderTextColor={theme.textMuted}
            style={styles.input} value={search} onChangeText={setSearch} autoCapitalize="none" autoCorrect={false} maxLength={100} />
          <ScrollView keyboardShouldPersistTaps="handled" style={styles.accountList}>
            {directory.loading && <ActivityIndicator color={theme.accent} accessibilityLabel="Loading accounts" />}
            {!!directory.error && <RecordCard styles={styles} title="Retry loading accounts" subtitle={directory.error} onPress={directory.retry} />}
            {directory.data?.accounts.map(account => <RecordCard key={account.uid} styles={styles} title={account.name}
              subtitle={detail(account.email, roleLabel(account.role))} selected={selected?.uid === account.uid} onPress={() => choose(account)} />)}
            {directory.data?.accounts.length === 0 && <Text style={styles.secondary}>No matching accounts.</Text>}
            {directory.data?.hasMore && <Text style={styles.secondary}>Showing the first 50 matches. Refine your search for more.</Text>}
          </ScrollView>
          <RecordCard styles={styles} title="Default view" selected={!selected} onPress={() => choose(null)} />
        </View>
      </View>
    </Modal>
  </View>;
}

const createStyles = theme => StyleSheet.create({
  recordHeading: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  recordCopy: { flex: 1, minWidth: 0 },
  screen: { flex: 1, minWidth: 0, minHeight: 0 },
  workspace: { flex: 1, width: '100%', minWidth: 0, minHeight: 0 },
  filterBar: { width: '100%', maxWidth: 1200, alignSelf: 'center', paddingHorizontal: spacing.md,
    paddingTop: spacing.sm, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  control: { minHeight: 44, flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    borderWidth: 1, borderColor: theme.border, backgroundColor: theme.surface, borderRadius: borderRadius.md, paddingHorizontal: spacing.md },
  controlLabel: { color: theme.text, fontWeight: '700', flexShrink: 1 },
  clear: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.sm },
  clearText: { color: theme.accent, fontWeight: '600' },
  content: { gap: spacing.sm },
  editActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  record: { gap: spacing.xs, borderWidth: 1, borderColor: theme.border, borderRadius: borderRadius.lg,
    backgroundColor: theme.surface, padding: spacing.md },
  selected: { borderColor: theme.borderActive, backgroundColor: theme.activeTint },
  recordTitle: { ...typography.h3, color: theme.text, flexShrink: 1 },
  secondary: { ...typography.bodySmall, color: theme.textSecondary },
  error: { ...typography.body, color: theme.danger },
  notice: { marginHorizontal: spacing.md, marginTop: spacing.sm, color: theme.text },
  dangerControl: { minHeight: 44, paddingHorizontal: spacing.md, justifyContent: 'center',
    alignSelf: 'flex-start', borderColor: theme.dangerBorder, borderWidth: 1, borderRadius: borderRadius.md },
  dangerText: { color: theme.danger, fontWeight: '700' },
  disabled: { opacity: 0.5 },
  overlay: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: theme.overlay, padding: spacing.md },
  dialog: { width: '100%', maxWidth: 520, maxHeight: '85%', padding: spacing.md, gap: spacing.sm, borderRadius: borderRadius.xl,
    backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border },
  dialogHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm },
  close: { height: 44, width: 44, alignItems: 'center', justifyContent: 'center' },
  input: { minHeight: 44, color: theme.text, backgroundColor: theme.surfaceLight, borderColor: theme.border, borderWidth: 1,
    borderRadius: borderRadius.md, paddingHorizontal: spacing.md },
  accountList: { flexGrow: 0, flexShrink: 1, minHeight: 84 },
});
