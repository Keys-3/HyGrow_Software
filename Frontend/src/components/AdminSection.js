import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { ChevronDown, RefreshCw, Users, X } from 'lucide-react-native';
import { fetchWithAuth, captureAuthSession } from '../services/authHeaders';
import { SENSOR_CHANNELS } from '../utils/sensorPreferences';
import { SENSOR_CONFIG } from '../utils/constants';
import { formatSensorValue } from '../utils/helpers';
import { borderRadius, spacing, typography, useThemeColors } from '../theme/theme';
import { CommercePageHeader, CommerceToolbar } from './CommercePage';
import { PageScrollView } from './layout/PageScrollView';
import { PressableScale } from './PressableScale';
import SensorCard from './SensorCard';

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

const glass = Platform.OS === 'web' ? { dataSet: { hygrowPanel: 'true' } } : {};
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
        if (!controller.signal.aborted && stillSignedIn()) setRequest({ path, revision, data: body });
      } catch (error) {
        if (!controller.signal.aborted && stillSignedIn()) setRequest({ path, revision, error: error.message });
      }
    }
    void load();
    return () => controller.abort();
  }, [adminId, path, revision]);
  const current = request?.path === path && request?.revision === revision ? request : null;
  return { ...current, loading: Boolean(path && !current), retry: () => setRevision(value => value + 1) };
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

function readingText(readings) {
  return Object.entries(readings ?? {}).flatMap(([sensor, value]) =>
    Object.hasOwn(SENSOR_CHANNELS, sensor) && Number.isFinite(value) ? [SENSOR_CHANNELS[sensor] + ' ' + Number(value.toFixed(2))] : []).join(' · ');
}

function RecordCard({ styles, title, subtitle, children, onPress, selected }) {
  const content = <><Text style={styles.recordTitle}>{title}</Text>
    {!!subtitle && <Text style={styles.secondary}>{subtitle}</Text>}{children}</>;
  if (onPress) return <PressableScale accessibilityRole="button" accessibilityState={{ selected }}
    style={[styles.record, selected && styles.selected]} {...(Platform.OS === 'web' && { 'aria-pressed': Boolean(selected), dataSet: { hygrowPanel: 'true' } })} onPress={onPress}>{content}</PressableScale>;
  return <View style={styles.record} {...glass}>{content}</View>;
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

function DashboardReadings({ reading, styles }) {
  const measurements = Object.entries(reading?.readings ?? {})
    .filter(([key, value]) => Object.hasOwn(SENSOR_CHANNELS, key) && Number.isFinite(value));
  return <>
    <Text accessibilityRole="header" style={styles.recordTitle}>Latest saved readings</Text>
    <Text style={styles.secondary}>{measurements.length ? dateLabel(reading.timestamp) : 'No saved readings for this device.'}</Text>
    <View style={styles.sensorGrid}>
      {measurements.map(([key, value]) => {
        const config = SENSOR_CONFIG[key];
        return <View key={key} style={styles.sensorTile}>
          <SensorCard sensorKey={key} label={SENSOR_CHANNELS[key]} value={value} displayValue={formatSensorValue(key, value)}
            color={config.color} unit={config.unit} provenance="Saved" compact />
        </View>;
      })}
    </View>
  </>;
}

function SectionRecords({ section, data, styles, device, cycle, setDevice, setCycle }) {
  if (data.orders) return <OrderRecords orders={data.orders} styles={styles} />;
  if (data.inventory) return <>
    {!data.inventory.length && <Text style={styles.secondary}>{section === 'market' ? 'No published listings.' : 'No inventory batches.'}</Text>}
    {data.inventory.map(item => <RecordCard key={item.id} styles={styles} title={item.name}
      subtitle={detail(item.quantity + ' ' + item.unit, money(item.price_per_unit), item.is_listed ? 'Listed' : 'Unlisted')} />)}
  </>;
  if (data.devices) return <>
    {!data.devices.length && <Text style={styles.secondary}>No paired devices.</Text>}
    {data.devices.map(item => <RecordCard key={item.deviceId} styles={styles} title={item.name}
      subtitle={detail(item.activeCrop, item.lastSeenAt ? 'Last seen ' + dateLabel(item.lastSeenAt) : 'No device reports')}
      selected={section === 'dashboard' && (device || data.deviceId) === item.deviceId}
      onPress={section === 'dashboard' ? () => setDevice(item.deviceId) : undefined} />)}
    {section === 'dashboard' && data.devices.length > 0 && <DashboardReadings reading={data.reading} styles={styles} />}
  </>;
  if (data.cycles) return <>
    {!data.cycles.length && <Text style={styles.secondary}>No crop cycles.</Text>}
    {data.cycles.map(item => <RecordCard key={item.id} styles={styles} title={item.crop}
      subtitle={detail(item.status, dateLabel(item.plantingDate))} selected={cycle === item.id}
      onPress={() => setCycle(cycle === item.id ? null : item.id)} />)}
    {cycle && !data.logs?.length && !data.observations?.length && <Text style={styles.secondary}>No saved logs for this crop cycle.</Text>}
    {data.logs?.map(log => <RecordCard key={'log-' + log.dateString} styles={styles} title={log.dateString}
      subtitle={detail(log.stage, log.sampleCount ? log.sampleCount + ' samples' : '', readingText(log.readings))} />)}
    {data.observations?.map(note => <RecordCard key={'note-' + note.id} styles={styles} title={(note.dateString || '') + ' · Observation'}
      subtitle={detail(note.stage, note.hasPhoto ? 'Photo attached' : '')}>
      {!!note.notes && <Text style={styles.secondary}>{note.notes}</Text>}
    </RecordCard>)}
  </>;
  if (data.conversations) return <>
    {!data.conversations.length && <Text style={styles.secondary}>No saved AI conversations.</Text>}
    {data.conversations.map(item => <RecordCard key={item.id} styles={styles} title={item.title} subtitle={dateLabel(item.updatedAt)} />)}
  </>;
  return <RecordCard styles={styles} title={data.account.name} subtitle={detail(data.account.email, roleLabel(data.account.role))}>
    <Text style={styles.secondary}>Joined {dateLabel(data.account.created_at)}</Text>
  </RecordCard>;
}

export function AdminSection({ adminId, section, selected, onSelect, children }) {
  const theme = useThemeColors();
  const router = useRouter();
  const styles = createStyles(theme);
  const [isChoosing, setChoosing] = useState(false);
  const [search, setSearch] = useState('');
  const [device, setDevice] = useState(null);
  const [cycle, setCycle] = useState(null);
  const [title, description, filterLabel] = sectionInfo[section];
  const directory = useAdminRead(adminId, isChoosing ? '/accounts?section=' + section + '&search=' + encodeURIComponent(search) : null);
  const detailPath = selected ? '/accounts/' + encodeURIComponent(selected.uid) + '/' + section +
    (device ? '?device=' + encodeURIComponent(device) : cycle ? '?cycle=' + encodeURIComponent(cycle) : '') : null;
  const result = useAdminRead(adminId, detailPath);

  const choose = account => {
    setDevice(null);
    setCycle(null);
    onSelect(account);
    setChoosing(false);
  };
  const useDefault = !selected && (section === 'settings' || section === 'market' || section === 'ai');

  return <View style={styles.screen}>
    <View style={styles.filterBar}>
      <PressableScale accessibilityRole="button" accessibilityLabel={'Filter ' + title + ' by account'}
        accessibilityState={{ expanded: isChoosing }} {...glass} style={styles.control}
        onPress={() => { setSearch(''); setChoosing(true); }}>
        <Users size={17} color={theme.accent} />
        <Text numberOfLines={1} style={styles.controlLabel}>{selected ? selected.name + ' · ' + roleLabel(selected.role) : 'Default view · Choose ' + filterLabel.toLowerCase()}</Text>
        <ChevronDown size={16} color={theme.textSecondary} />
      </PressableScale>
      {!!selected && <PressableScale accessibilityRole="button" onPress={() => choose(null)} style={styles.clear}>
        <Text style={styles.clearText}>Clear filter</Text>
      </PressableScale>}
    </View>
    {useDefault ? children : <PageScrollView contentContainerStyle={styles.content} testID={'admin-section-' + section}>
      <CommercePageHeader title={title} subtitle={selected ? selected.email : description}
        meta={selected ? roleLabel(selected.role) + ' · View only' : undefined}
        actionLabel={selected ? 'Refresh' : undefined} onAction={result.retry}
        busy={result.loading} actionIcon={<RefreshCw size={16} color={theme.accent} />}>
        {section === 'dashboard' && <PressableScale accessibilityRole="button" style={styles.control} {...glass}
          onPress={() => router.navigate('/manage-devices')}>
          <Text style={styles.controlLabel}>Devices</Text>
        </PressableScale>}
      </CommercePageHeader>
      {result.loading && <ActivityIndicator color={theme.accent} accessibilityLabel={'Loading ' + title} />}
      {!!result.error && <Text accessibilityRole="alert" style={styles.error}>{result.error}</Text>}
      {!selected && section === 'orders' && <OrderRecords orders={[]} styles={styles} />}
      {!!result.data && <SectionRecords key={selected.uid} section={section} data={result.data}
        styles={styles} device={device} cycle={cycle} setDevice={setDevice} setCycle={setCycle} />}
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
  screen: { flex: 1, minWidth: 0 },
  filterBar: { width: '100%', maxWidth: 1200, alignSelf: 'center', paddingHorizontal: spacing.md,
    paddingTop: spacing.sm, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  control: { minHeight: 44, flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    borderWidth: 1, borderColor: theme.border, backgroundColor: theme.surface, borderRadius: borderRadius.md, paddingHorizontal: spacing.md },
  controlLabel: { color: theme.text, fontWeight: '700', flexShrink: 1 },
  clear: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.sm },
  clearText: { color: theme.accent, fontWeight: '600' },
  content: { gap: spacing.sm },
  sensorGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  sensorTile: { flexGrow: 1, flexBasis: 170, minWidth: 0, maxWidth: 320 },
  record: { gap: spacing.xs, borderWidth: 1, borderColor: theme.border, borderRadius: borderRadius.lg,
    backgroundColor: theme.surface, padding: spacing.md },
  selected: { borderColor: theme.borderActive, backgroundColor: theme.activeTint },
  recordTitle: { ...typography.h3, color: theme.text, flexShrink: 1 },
  secondary: { ...typography.bodySmall, color: theme.textSecondary },
  error: { ...typography.body, color: theme.danger },
  overlay: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: theme.overlay, padding: spacing.md },
  dialog: { width: '100%', maxWidth: 520, maxHeight: '85%', padding: spacing.md, gap: spacing.sm, borderRadius: borderRadius.xl,
    backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border },
  dialogHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm },
  close: { height: 44, width: 44, alignItems: 'center', justifyContent: 'center' },
  input: { minHeight: 44, color: theme.text, backgroundColor: theme.surfaceLight, borderColor: theme.border, borderWidth: 1,
    borderRadius: borderRadius.md, paddingHorizontal: spacing.md },
  accountList: { flexGrow: 0, flexShrink: 1, minHeight: 84 },
});
