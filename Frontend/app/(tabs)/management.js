import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useIsFocused, useRouter } from 'expo-router';
import { ActivityIndicator, Platform, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { Boxes, CheckCircle2, ChevronRight, Cpu, History, Landmark, LayoutDashboard, Package, RefreshCw, Search, Sprout, Users, X } from 'lucide-react-native';
import { AdminSelectionContext } from '../../src/hooks/useAdminSelection';
import { useAdminRead } from '../../src/hooks/useAdminRead';
import useAuth from '../../src/hooks/useAuth';
import { PageScrollView } from '../../src/components/layout/PageScrollView';
import { PressableScale } from '../../src/components/PressableScale';
import { AdminAccount } from '../../src/components/AdminAccount';
import { AdminDecision, AdminOverview, TransferReview } from '../../src/components/AdminOperations';
import { cashDue, managementLabel, managementRecord, managementSections } from '../../src/utils/adminManagement';
import { borderRadius, spacing, typography, useThemeColors } from '../../src/theme/theme';

const icons = { overview: LayoutDashboard, payouts: Landmark, accounts: Users, devices: Cpu, crops: Sprout, inventory: Boxes, orders: Package, activity: History };
const sections = Object.keys(managementSections);

export default function Management() {
  const { user } = useAuth();
  const selection = useContext(AdminSelectionContext);
  if (user?.role !== 'admin' || !selection) return null;
  return <Directory key={user.id} adminId={user.id} selection={selection} />;
}

function Directory({ adminId, selection }) {
  const router = useRouter();
  const focused = useIsFocused();
  const colors = useThemeColors();
  const { width, fontScale } = useWindowDimensions();
  const compact = width / fontScale < 940;
  const styles = useMemo(() => createStyles(colors, compact), [colors, compact]);
  const [section, setSection] = useState('overview');
  const [decision, setDecision] = useState(null);
  const [notice, setNotice] = useState('');
  const [expanded, setExpanded] = useState(false);
  const overview = section === 'overview';
  const collapseFilters = compact && section === 'orders';
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [page, setPage] = useState(1);
  const scroll = useRef(null);
  const [accountId, setAccountId] = useState(null);
  const [title, placeholder, filters] = managementSections[section];
  useEffect(() => { scroll.current?.scrollTo({ y: 0, animated: false }); }, [page, section]);
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);
  const pending = search.trim() !== query;
  const path = '/management/' + section + '?search=' + encodeURIComponent(query) + '&filter=' + filter + '&page=' + page;
  const { data, loading, retry, error } = useAdminRead(adminId, focused && !accountId && !pending ? path : null);

  function openWorkspace(account, href, deviceId) {
    if (deviceId) selection.deviceSelections.set(JSON.stringify([adminId, account.uid]), deviceId);
    selection.select(account);
    router.push(href);
  }
  function switchSection(key, initialFilter = 'all') {
    setSection(key);
    setFilter(initialFilter);
    setNotice('');
    setExpanded(false);
    setSearch('');
    setQuery('');
    setPage(1);
  }

  if (accountId) return <AdminAccount key={accountId} adminId={adminId} uid={accountId} openWorkspace={openWorkspace}
    onBack={() => { setAccountId(null); retry(); }} />;

  const pages = data ? Math.ceil(data.total / data.pageSize) : 0;
  const busy = loading || pending;
  const button = (label, onPress, disabled = false, primary = false) =>
    <PressableScale accessibilityRole="button" disabled={disabled} accessibilityState={{ disabled }}
      style={[styles.button, primary && styles.filterSelected, disabled && styles.disabled]} onPress={onPress}>
      <Text style={[styles.buttonText, primary && styles.filterTextSelected]}>{label}</Text>
    </PressableScale>;
  const tab = key => {
    const Icon = icons[key];
    const active = section === key;
    return <PressableScale key={key} accessibilityRole="button" accessibilityState={{ selected: active }}
      accessibilityLabel={managementSections[key][0]} onPress={() => switchSection(key)}
      style={[styles.tab, active && styles.tabActive]}>
      <Icon size={18} color={active ? colors.accent : colors.textSecondary} />
      <Text style={[styles.tabTitle, active && styles.tabTitleActive]}>{managementSections[key][0]}</Text>
    </PressableScale>;
  };
  return <PageScrollView ref={scroll} testID="management-page" contentContainerStyle={styles.page}>
    <View style={styles.line}>
      <Text accessibilityRole="header" aria-level={1} style={styles.title}>Management</Text>
      <PressableScale accessibilityRole="button" accessibilityLabel="Refresh management" style={styles.refresh}
        onPress={retry} disabled={busy}><RefreshCw size={19} color={colors.accent} /></PressableScale>
    </View>
    <View accessibilityLabel="Management sections" style={styles.tabs}>
      {compact ? <>
        <View style={styles.tabRow}>{sections.slice(0, 4).map(tab)}</View>
        <View style={styles.tabRow}>{sections.slice(4).map(tab)}</View>
      </> : <View style={styles.tabRow}>{sections.map(tab)}</View>}
    </View>
    {!!notice && <View style={styles.notice}><CheckCircle2 size={17} color={colors.success} />
      <Text accessibilityLiveRegion="polite" style={styles.success}>{notice}</Text></View>}
    {!overview && <>
    <View style={styles.search}>
      <Search size={18} color={colors.textSecondary} />
      <TextInput style={styles.input} accessibilityLabel={placeholder} placeholder={placeholder} placeholderTextColor={colors.textMuted}
        value={search} maxLength={100} autoCapitalize="none" autoCorrect={false} returnKeyType="search"
        onChangeText={text => { setSearch(text); setPage(1); }} />
      {!!search && <PressableScale accessibilityRole="button" accessibilityLabel="Clear search" style={styles.refresh}
        onPress={() => { setSearch(''); setQuery(''); setPage(1); }}><X size={18} color={colors.text} /></PressableScale>}
    </View>
    <View style={styles.filters}>
      {['all', ...filters].filter(key => !collapseFilters || expanded || key === filter || key === 'all').map(key => <PressableScale key={key} accessibilityRole="button"
        accessibilityState={{ selected: key === filter }} {...(Platform.OS === 'web' && { 'aria-pressed': key === filter })}
        style={[styles.button, key === filter && styles.filterSelected]} onPress={() => { setFilter(key); setPage(1); setNotice(''); setExpanded(false); }}>
        <Text style={[styles.buttonText, key === filter && styles.filterTextSelected]}>{managementLabel(key)}</Text>
      </PressableScale>)}
      {collapseFilters && button(expanded ? 'Fewer filters' : 'More filters', () => setExpanded(!expanded))}
    </View>
    </>}
    {busy && <ActivityIndicator color={colors.accent} accessibilityLabel={'Loading ' + title.toLowerCase()} />}
    {!!error && <View style={styles.empty}><Text accessibilityRole="alert" style={styles.error}>{error}</Text>
      {button('Try again', retry)}</View>}
    {data && <>
      {overview && <AdminOverview data={data} compact={compact} switchSection={switchSection} />}
      {section === 'payouts' && !data.onlineAvailable && <Text style={styles.secondary}>
        Online checkout is off. Set up Razorpay Route to approve grower accounts.
      </Text>}
      <View style={styles.line}>
        <Text accessibilityRole="header" aria-level={2} style={styles.heading}>{overview ? 'Latest orders' : title}</Text>
        {overview ? button('All orders', () => switchSection('orders')) : <Text accessibilityLiveRegion="polite" style={styles.secondary}>
          {data.items.length ? ((page - 1) * data.pageSize + 1) + '–' + ((page - 1) * data.pageSize + data.items.length) + ' of ' + data.total : '0 results'}
        </Text>}
      </View>
      {data.items.length === 0 ? <View style={styles.empty}>
        <Text style={styles.secondary}>{filter !== 'all' || query ? 'No matches. Try a different search or filter.' :
          overview ? 'Customer orders will appear here as they arrive.' :
            section === 'payouts' ? 'Grower payout requests will appear here for review.' : 'No records to show.'}</Text>
        {(filter !== 'all' || query || page > 1) && button('Reset filters', () => switchSection(section))}
      </View> : <View style={styles.list}>
        {data.items.map((item, index) => {
          const row = managementRecord(section, item);
          const owner = item.account;
          const Row = owner ? PressableScale : View;
          const tone = ['active', 'growing', 'listed', 'delivered', 'approved'].includes(item.status) ? colors.success
            : ['suspended', 'cancelled', 'sold_out', 'rejected'].includes(item.status) ? colors.danger : colors.textSecondary;
          const review = section === 'payouts';
          const decide = action => setDecision({ item, action });
          const cash = cashDue(item);
          return <View key={item.id + ':' + owner?.uid} style={[index > 0 && styles.divider, review && !compact && styles.payout]}>
          <Row style={[styles.row, review && !compact && styles.payoutRow]}
            {...(owner && { accessibilityRole: 'button', activeScale: 0.995,
              onPress: () => row.href ? openWorkspace(owner, row.href, section === 'devices' ? item.id : undefined) : setAccountId(owner.uid) })}>
            <View style={styles.copy}>
              <Text style={styles.rowTitle}>{row.title}</Text>
              <Text style={styles.secondary}>{row.subtitle}</Text>
              {compact && <Text style={styles.secondary}>{row.info}</Text>}
              {!!row.payment && <Text style={[styles.payment, ['failed', 'reversed'].includes(item.payoutStatus) && styles.error]}>{row.payment}</Text>}
              {compact && !!row.split && <Text style={styles.secondary}>{row.split}</Text>}
              {review && !!item.reviewer && <Text style={styles.secondary}>Reviewed by {item.reviewer}</Text>}
              {review && !!item.reason && <Text style={styles.secondary}>{item.reason}</Text>}
            </View>
            {!compact && <View style={styles.meta}><Text style={styles.secondary}>{row.info}</Text>
              {!!row.split && <Text style={styles.secondary}>{row.split}</Text>}</View>}
            <Text style={[styles.status, { color: tone }]}>{managementLabel(item.status)}</Text>
            {owner ? <ChevronRight size={17} color={colors.textSecondary} /> : <View style={styles.spacer} />}
          </Row>
          {cash && <View style={styles.actions}>{button('Reconcile cash', () => decide('cash'))}</View>}
          {section === 'orders' && !!item.transferId && item.payoutStatus !== 'processed' &&
            <TransferReview item={item} adminId={adminId} onRefresh={() => { setNotice('Transfer status checked.'); retry(); }} />}
          {review && item.status === 'pending' && <View style={[styles.actions, !compact && styles.payoutActions]}>
            {button('Decline', () => decide('rejected'), item.suspended)}
            {button('Review account', () => decide('approved'), !item.verified || item.suspended || !data.onlineAvailable, true)}
          </View>}
          {review && item.status === 'approved' && <View style={[styles.actions, !compact && styles.payoutActions]}>
            {button('Revoke access', () => decide('rejected'), item.suspended)}
          </View>}
          {review && item.status === 'rejected' && !compact && <View style={styles.payoutActions} />}
          </View>;
        })}
      </View>}
      {!overview && (pages > 1 || page > 1) && <View style={styles.line}>
        {button('Previous', () => setPage(page - 1), page === 1)}
        <Text style={styles.secondary}>{page > pages ? 'Page unavailable' : 'Page ' + page + ' of ' + pages}</Text>
        {button('Next', () => setPage(page + 1), page >= pages)}
      </View>}
    </>}
    {decision && <AdminDecision {...decision} adminId={adminId} onCancel={() => setDecision(null)}
      onSaved={message => { setDecision(null); setNotice(message); retry(); scroll.current?.scrollTo({ y: 0, animated: false }); }} />}
  </PageScrollView>;
}

const createStyles = (c, compact) => StyleSheet.create({
  page: { gap: spacing.md, paddingTop: compact ? spacing.md : spacing.xl },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, flexWrap: 'wrap' },
  title: { ...typography.display, fontSize: compact ? 30 : 36, lineHeight: 42, color: c.text, flexShrink: 1 },
  refresh: { width: 44, height: 44, justifyContent: 'center', alignItems: 'center' },
  tabs: { gap: spacing.xs },
  tabRow: { flexDirection: 'row', alignItems: 'stretch' },
  tab: { flex: 1, flexDirection: compact ? 'column' : 'row', gap: compact ? spacing.xs : spacing.sm,
    alignItems: 'center', justifyContent: 'center', minHeight: 48, paddingVertical: spacing.sm,
    borderBottomWidth: 2, borderColor: c.border },
  tabActive: { borderColor: c.accent },
  tabTitle: { ...typography.body, fontSize: compact ? 13 : 15, textAlign: 'center', fontWeight: '600', color: c.textSecondary },
  tabTitleActive: { color: c.accent, fontWeight: '800' },
  search: { borderRadius: borderRadius.md, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface,
    flexDirection: 'row', alignItems: 'center', paddingLeft: spacing.md, gap: spacing.sm },
  input: { flex: 1, minHeight: 48, fontSize: 15, color: c.text, paddingRight: spacing.sm },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  button: { borderWidth: 1, borderColor: c.border, borderRadius: borderRadius.md, minHeight: 44, justifyContent: 'center',
    alignItems: 'center', paddingHorizontal: compact ? 12 : spacing.md, backgroundColor: c.surface },
  disabled: { opacity: 0.5 },
  buttonText: { ...typography.bodySmall, color: c.text, fontWeight: '600' },
  filterSelected: { backgroundColor: c.isDarkMode ? c.activeTint : c.action, borderColor: c.isDarkMode ? c.accent : c.action },
  filterTextSelected: { color: c.isDarkMode ? c.accent : c.actionText },
  heading: { ...typography.h2, color: c.text },
  empty: { paddingVertical: spacing.xl, alignItems: 'center', gap: spacing.md },
  error: { ...typography.body, color: c.danger },
  list: { backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, borderRadius: borderRadius.lg },
  row: { paddingHorizontal: compact ? 12 : spacing.lg, paddingVertical: spacing.md, flexDirection: 'row',
    alignItems: 'center', gap: compact ? spacing.sm : spacing.md },
  divider: { borderTopWidth: 1, borderColor: c.border },
  copy: { flex: 1, minWidth: 0, gap: spacing.xs },
  rowTitle: { ...typography.h3, color: c.text },
  secondary: { ...typography.bodySmall, lineHeight: 19, color: c.textSecondary },
  meta: { flex: 0.9, gap: spacing.xs },
  notice: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center' },
  success: { ...typography.body, color: c.success, flexShrink: 1 },
  payment: { ...typography.bodySmall, fontWeight: '700', color: c.accent },
  actions: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap', justifyContent: compact ? 'center' : 'flex-end',
    paddingHorizontal: spacing.md, paddingBottom: spacing.md },
  payout: { flexDirection: 'row', alignItems: 'center' },
  payoutRow: { flex: 1, minWidth: 0 },
  payoutActions: { width: 272, paddingHorizontal: 0, paddingRight: spacing.md, paddingBottom: 0 },
  status: { ...typography.bodySmall, fontWeight: '700', textAlign: 'right', width: compact ? '22%' : 114 },
  spacer: { width: 17 },
});
