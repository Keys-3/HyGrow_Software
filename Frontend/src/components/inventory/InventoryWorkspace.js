import { useCallback, useState, useMemo, memo } from 'react';
import {
  View, Text, StyleSheet, FlatList, RefreshControl, ActivityIndicator,
  TextInput, Pressable, useWindowDimensions,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { ShoppingBag, Plus, Lock, PackageOpen, ArrowRight, Search, X, Sprout, RefreshCw, ChevronDown, ChevronUp } from 'lucide-react-native';

import useInventory from '../../hooks/useInventory';
import { useAccountWorkspace } from '../AccountWorkspace';
import useAppStore from '../../store/useAppStore';
import { useThemeColors, typography, buttonLabelAlignment } from '../../theme/theme';
import { listAllDeviceCycles } from '../../services/ownedDevices';
import { canOpenMarketOrders, getDesktopSidebarMetrics } from '../../utils/appNavigation';
import { harvestsToRecord, inventoryDate, inventoryMoney, inventoryQuantity, selectInventorySection, inventorySectionHref } from '../../utils/inventorySections';
import { InventorySectionTabs } from './InventorySectionTabs';
import { InventoryPhoto } from './InventoryPhoto';
import PressableScale from '../PressableScale';

const keyOf = item => item.id;
const StockRow = memo(function StockRow({ item, last, onEdit, colors, styles, compact }) {
  const soldOut = !item.quantity;
  const active = item.is_listed && !soldOut;
  const price = item.price_per_unit ? inventoryMoney(item.price_per_unit) + ' / ' + item.unit : 'Not set';
  const quantity = inventoryQuantity(item.quantity, item.unit);
  const action = soldOut ? 'Restock' : active ? 'Edit listing' : 'Prepare to sell';
  const detail = [item.category, inventoryDate(item.created_at)].filter(Boolean).join(' · ');
  return <Pressable accessibilityRole="button" accessibilityLabel={[action, item.name, quantity, price].join(', ')}
    onPress={() => onEdit(item.id)}
    style={({ hovered, pressed }) => [styles.row, last && styles.rowEnd, (hovered || pressed) && styles.highlight]}>
    <InventoryPhoto item={item} style={styles.thumb} />
    <View style={styles.identity}>
      <Text style={styles.name} numberOfLines={2}>{item.name}</Text>
      <Text style={styles.secondary}>{detail}</Text>
      {compact && <Text style={styles.value}>{soldOut ? 'Out of stock' : quantity}   ·   {item.price_per_unit ? price : 'Set price'}</Text>}
    </View>
    {!compact && <>
      <Text style={[styles.number, soldOut && { color: colors.danger }]}>{soldOut ? 'Out of stock' : quantity}</Text>
      <Text style={[styles.number, !item.price_per_unit && styles.secondary]}>{price}</Text>
    </>}
    <View style={styles.next}>
      <Text style={styles.nextLabel}>{action}</Text>
      <ArrowRight size={16} color={colors.accent} />
    </View>
  </Pressable>;
});

function HarvestImports({ user, stock, colors, styles, onImport }) {
  const workspace = useAccountWorkspace();
  const [source, setSource] = useState(null);
  const [expanded, setExpanded] = useState(false);
  const [retry, setRetry] = useState(0);
  useFocusEffect(useCallback(() => {
    let active = true;
    listAllDeviceCycles(workspace ?? undefined).then(({ cycles }) => {
      if (active) setSource({ uid: user.id, cycles });
    }).catch(() => {
      if (active) setSource({ uid: user.id, failed: true });
    });
    return () => { active = false; };
  }, [workspace, user.id, retry]));
  if (!source || source.uid !== user.id) return null;
  if (source.failed) return <View style={styles.inlineError}>
    <Text style={styles.secondary}>Plant Logs could not load.</Text>
    <PressableScale accessibilityRole="button" onPress={() => { setSource(null); setRetry(x => x + 1); }} style={styles.link}>
      <Text style={styles.nextLabel}>Retry</Text>
    </PressableScale>
  </View>;
  const pending = harvestsToRecord(source.cycles, stock);
  if (!pending.length) return null;
  const remaining = pending.length - 2;
  return <View style={styles.imports}>
    <View style={styles.line}>
      <Sprout size={18} color={colors.leaf} />
      <Text accessibilityRole="header" style={styles.importTitle}>From Plant Logs</Text>
    </View>
    <Text style={styles.secondary}>Add a quantity to bring {pending.length === 1 ? 'this harvest' : 'these harvests'} into stock.</Text>
    {(expanded ? pending : pending.slice(0, 2)).map(cycle => <PressableScale key={cycle.id}
      accessibilityRole="button" accessibilityLabel={'Add ' + cycle.crop + ' from Plant Logs'}
      style={styles.importRow} onPress={() => onImport(cycle)}>
      <InventoryPhoto item={{ name: cycle.crop }} style={styles.importPhoto} />
      <View style={styles.identity}>
        <Text style={styles.importTitle} numberOfLines={2}>{cycle.crop}</Text>
        <Text style={styles.secondary}>{[cycle.deviceName, inventoryDate(cycle.endedAt)].filter(Boolean).join(' · ')}</Text>
      </View>
      <View style={styles.line}>
        <Plus size={16} color={colors.accent} />
        <Text style={styles.nextLabel}>Add stock</Text>
      </View>
    </PressableScale>)}
    {remaining > 0 && <PressableScale accessibilityRole="button" accessibilityState={{ expanded }}
      onPress={() => setExpanded(!expanded)} style={styles.link}>
      <Text style={styles.nextLabel}>{expanded ? 'Show fewer' : 'Show ' + remaining + ' more'}</Text>
      {expanded ? <ChevronUp size={16} color={colors.accent} /> : <ChevronDown size={16} color={colors.accent} />}
    </PressableScale>}
  </View>;
}

export default function InventoryWorkspace({ section = 'available' }) {
  const router = useRouter();
  const { inventory, loading, error, fetchInventory, refreshInventory } = useInventory();
  const signedInUser = useAppStore(state => state.user);
  const user = useAccountWorkspace()?.account ?? signedInUser;
  const listed = section === 'listed';
  const defaultFilter = listed ? 'all' : 'in-stock';
  const [search, setSearch] = useState('');
  const [stockFilter, setStockFilter] = useState(defaultFilter);
  const { width } = useWindowDimensions();
  const usable = width - (width >= 768 ? getDesktopSidebarMetrics(width).reservedWidth : 0);
  const compact = usable < 830;
  const colors = useThemeColors();
  const styles = useMemo(() => createStyles(colors, compact, usable < 530), [colors, compact, usable]);
  useFocusEffect(useCallback(() => fetchInventory(), [fetchInventory]));
  const navigateToEdit = useCallback((id, cycle) => {
    const base = '/(tabs)/inventory/edit?returnTo=' + section;
    if (cycle) router.push({ pathname: '/inventory/edit',
      params: { returnTo: section, harvestCrop: cycle.crop, harvestCycleId: cycle.id } });
    else router.push(id ? base + '&inventoryId=' + encodeURIComponent(id) : base);
  }, [router, section]);

  const sectionItems = useMemo(() => selectInventorySection(inventory, section), [inventory, section]);
  const filtered = useMemo(() => selectInventorySection(sectionItems, section, stockFilter, search),
    [sectionItems, section, stockFilter, search]);
  const listedCount = listed ? sectionItems.length : inventory.length - sectionItems.length;
  const availableCount = inventory.length - listedCount;
  const filtersApplied = !!search.trim() || stockFilter !== defaultFilter;
  const canPrepare = listed && availableCount > 0;
  const inStock = sectionItems.filter(item => item.quantity > 0).length;
  const filters = [
    ['all', 'All', sectionItems.length],
    ['in-stock', 'In stock', inStock],
    ['out-of-stock', 'Out of stock', sectionItems.length - inStock],
  ];
  const renderItem = useCallback(({ item, index }) => <StockRow item={item}
    last={index === filtered.length - 1} colors={colors} styles={styles} compact={compact} onEdit={navigateToEdit} />,
  [filtered.length, colors, styles, compact, navigateToEdit]);

  if (user?.role !== 'farmer') return <View style={styles.empty}>
    <Lock size={30} color={colors.accent} />
    <Text style={styles.heading}>Grower inventory</Text>
    <Text style={styles.center}>Sign in as a grower to manage your harvests.</Text>
  </View>;

  return <View style={styles.container}>
    <FlatList contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled"
      data={filtered} keyExtractor={keyOf} renderItem={renderItem}
      refreshControl={<RefreshControl refreshing={loading && inventory.length > 0} onRefresh={refreshInventory} tintColor={colors.primary} />}
      ListHeaderComponent={<>
        <View style={styles.header}>
          <View style={styles.intro}>
            <Text style={styles.title} accessibilityRole="header">Inventory</Text>
            <Text style={styles.description}>{listed
              ? 'Edit your listings here. Customers only see produce in stock.'
              : 'Save your harvests here, then choose what to sell.'}</Text>
          </View>
          <View style={styles.actions}>
            {canOpenMarketOrders(user?.role) && <PressableScale accessibilityRole="button" style={styles.button} onPress={() => router.push('/orders')}>
              <ShoppingBag size={17} color={colors.text} />
              <Text style={styles.buttonText}>Orders</Text>
            </PressableScale>}
            <PressableScale accessibilityRole="button" style={[styles.button, styles.primary]} onPress={() => navigateToEdit()}>
              <Plus size={18} color={colors.actionText} />
              <Text style={styles.primaryText}>Add harvest</Text>
            </PressableScale>
          </View>
        </View>
        <InventorySectionTabs selected={section} availableCount={availableCount} listedCount={listedCount}
          onSelect={next => router.replace(inventorySectionHref(next))} />
        {!listed && !loading && !error && <HarvestImports stock={inventory} user={user} styles={styles} colors={colors}
          onImport={cycle => navigateToEdit(null, cycle)} />}
        {error ? <View style={styles.inlineError}>
          <Text accessibilityRole="alert" style={styles.secondary}>{error}</Text>
          <PressableScale accessibilityRole="button" disabled={loading} style={styles.link} onPress={refreshInventory}>
            <RefreshCw size={16} color={colors.accent} />
            <Text style={styles.nextLabel}>Try again</Text>
          </PressableScale>
        </View> : null}
        {sectionItems.length > 0 && <View style={styles.toolbar}>
          <View style={styles.searchBox}>
            <Search size={18} color={colors.textMuted} />
            <TextInput style={styles.search} accessibilityLabel="Search produce" placeholder="Search produce or category"
              placeholderTextColor={colors.textMuted} value={search} onChangeText={setSearch} />
            {!!search && <Pressable accessibilityRole="button" accessibilityLabel="Clear search" style={styles.clear} onPress={() => setSearch('')}>
              <X size={17} color={colors.text} />
            </Pressable>}
          </View>
          <View style={styles.filters}>
            {filters.map(([key, label, count]) => {
              const selected = key === stockFilter;
              return <Pressable key={key} accessibilityRole="button" accessibilityLabel={label + ', ' + count}
                accessibilityState={{ selected }} onPress={() => setStockFilter(key)}
                style={[styles.filter, selected && styles.filterActive]}>
                <Text style={[styles.filterText, selected && styles.filterSelected]}>{label}  {count}</Text>
              </Pressable>;
            })}
          </View>
        </View>}
        {!!filtered.length && !compact && <View style={styles.columns}>
          <Text style={[styles.column, styles.identity]}>Produce</Text>
          <Text style={[styles.column, styles.numberColumn]}>Quantity</Text>
          <Text style={[styles.column, styles.numberColumn]}>Selling price</Text>
          <View style={styles.finalColumn} />
        </View>}
      </>}
      ListEmptyComponent={loading ? <View style={styles.empty}>
        <ActivityIndicator color={colors.accent} />
        <Text style={styles.center}>Loading inventory…</Text>
      </View> : error ? null : <View style={styles.empty}>
        <PackageOpen size={36} color={colors.accent} />
        <Text accessibilityRole="header" style={styles.heading}>
          {filtersApplied ? 'No matches' : sectionItems.length ? 'Nothing in stock' : listed ? 'No listings yet' : 'No saved harvests yet'}
        </Text>
        <Text style={styles.center}>{filtersApplied ? 'Try a different crop or clear the filters.'
          : sectionItems.length ? 'Open an empty batch to add more stock.'
            : canPrepare ? 'Choose a harvest, set a price and publish it here.'
              : 'Save a batch privately. You can add photos and a selling price later.'}</Text>
        <PressableScale accessibilityRole="button" style={[styles.button, styles.primary]} onPress={() => {
          if (filtersApplied) { setSearch(''); setStockFilter(defaultFilter); }
          else if (sectionItems.length) setStockFilter('out-of-stock');
          else if (canPrepare) router.replace('/inventory');
          else navigateToEdit();
        }}>
          <Text style={styles.primaryText}>{filtersApplied ? 'Clear filters' : sectionItems.length ? 'View out of stock'
            : canPrepare ? 'Choose a harvest' : 'Add first batch'}</Text>
        </PressableScale>
      </View>}
    />
  </View>;
}

const createStyles = (c, compact, narrow) => {
  const secondary = { fontSize: 13, lineHeight: 19, color: c.textMuted, flexShrink: 1 };
  const button = { ...buttonLabelAlignment, fontSize: 14, lineHeight: 20, fontWeight: '700', flexShrink: 1 };
  const number = { width: '18%', fontVariant: ['tabular-nums'] };
  const line = { flexDirection: 'row', alignItems: 'center', gap: 7 };
  const grid = { ...line, gap: 16, paddingHorizontal: 20, borderWidth: 1, borderColor: c.border };
  const top = { borderTopLeftRadius: 14, borderTopRightRadius: 14 };
  const end = { borderBottomLeftRadius: 14, borderBottomRightRadius: 14 };
  return StyleSheet.create({
    container: { flex: 1 },
    content: { width: '100%', maxWidth: 1170, alignSelf: 'center', padding: narrow ? 16 : 26, paddingBottom: 82 },
    header: { flexDirection: compact ? 'column' : 'row', alignItems: compact ? 'stretch' : 'center', gap: 18, marginBottom: compact ? 15 : 24 },
    intro: { flex: compact ? undefined : 1, gap: 5 },
    title: { ...(compact ? typography.h1 : typography.display), color: c.text },
    description: { fontSize: 15, lineHeight: 22, color: c.textSecondary },
    actions: { ...line, gap: 10 },
    button: { ...line, justifyContent: 'center', flexGrow: narrow ? 1 : 0, minHeight: 46, paddingVertical: 10, paddingHorizontal: narrow ? 12 : 18,
      borderWidth: 1, borderColor: c.border, borderRadius: 11, backgroundColor: c.surface },
    buttonText: { ...button, color: c.text },
    primary: { backgroundColor: c.action, borderColor: c.action },
    primaryText: { ...button, color: c.actionText },
    line,
    link: { ...line, minHeight: 44, justifyContent: 'center' },
    imports: { padding: narrow ? 14 : 18, gap: 5, borderRadius: 14, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, marginBottom: 18 },
    importRow: { ...line, borderTopWidth: 1, borderColor: c.border, marginTop: 7, paddingTop: 11, gap: 12 },
    importPhoto: { width: 48, height: 48, borderRadius: 10, backgroundColor: c.surfaceLight },
    importTitle: { fontSize: 16, lineHeight: 22, fontWeight: '700', color: c.text },
    inlineError: { ...line, justifyContent: 'space-between', padding: 12, marginBottom: 14, borderWidth: 1, borderRadius: 12, borderColor: c.border, backgroundColor: c.surface },
    toolbar: { flexDirection: compact ? 'column' : 'row', alignItems: compact ? 'stretch' : 'center',
      justifyContent: 'space-between', gap: 10, marginBottom: 14 },
    searchBox: { ...line, flex: compact ? undefined : 1, maxWidth: compact ? undefined : 420, backgroundColor: c.surface,
      borderWidth: 1, borderColor: c.border, paddingLeft: 14, borderRadius: 11 },
    search: { minWidth: 0, flex: 1, minHeight: 44, paddingHorizontal: 5, fontSize: 14, color: c.text },
    clear: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' },
    filters: { ...line, gap: 2, backgroundColor: c.surfaceLight, padding: 3, borderRadius: 12 },
    filter: { minHeight: 42, flexGrow: 1, flexShrink: 1, alignItems: 'center', justifyContent: 'center',
      borderRadius: 9, borderWidth: 1, borderColor: 'transparent', paddingHorizontal: narrow ? 5 : 14, paddingVertical: 6 },
    filterActive: { borderColor: c.border, backgroundColor: c.surface },
    filterText: { ...button, color: c.textMuted, fontSize: narrow ? 12 : 13 },
    filterSelected: { color: c.text },
    columns: { ...grid, ...top, paddingVertical: 13, backgroundColor: c.surfaceLight },
    column: { ...secondary, fontSize: 13, fontWeight: '700', color: c.textSecondary },
    numberColumn: number,
    finalColumn: { width: 150 },
    row: { ...grid, backgroundColor: c.surface, borderTopWidth: compact ? 1 : 0,
      ...(compact && { ...top, ...end, flexWrap: 'wrap', marginBottom: 12, gap: 12, paddingHorizontal: 14 }),
      paddingVertical: compact ? 14 : 17 },
    rowEnd: end,
    highlight: { backgroundColor: c.surfaceMuted },
    identity: { flex: 1, minWidth: 0, gap: 4 },
    thumb: { width: narrow ? 76 : 84, height: narrow ? 76 : 70, backgroundColor: c.surfaceLight, borderRadius: 11 },
    name: { fontSize: compact ? 17 : 18, fontWeight: '700', lineHeight: 23, color: c.text, flexShrink: 1 },
    secondary,
    number: { ...number, fontSize: 16, lineHeight: 22, fontWeight: '600', color: c.text },
    value: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: c.text },
    next: { ...line, justifyContent: 'center', width: compact ? '100%' : 150, minHeight: 44, borderRadius: 10, backgroundColor: c.surfaceLight },
    nextLabel: { ...button, color: c.accent, fontSize: 13 },
    empty: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 22, paddingVertical: 44, gap: 12,
      borderWidth: 1, borderColor: c.border, borderRadius: 14, backgroundColor: c.surface },
    heading: { ...typography.h1, fontSize: 23, lineHeight: 30, textAlign: 'center', color: c.text },
    center: { ...secondary, fontSize: 15, lineHeight: 22, textAlign: 'center', maxWidth: 340, marginBottom: 6 },
  });
};
