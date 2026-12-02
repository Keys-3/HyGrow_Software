import { selectInventorySection, inventorySectionHref } from '../../utils/inventorySections';
import { InventorySectionTabs } from './InventorySectionTabs';
import { canOpenMarketOrders } from '../../utils/appNavigation';
import SafeImage from '../SafeImage';
import React, { useCallback, useState, useMemo, useEffect } from 'react';
import { View, Text, StyleSheet, FlatList, RefreshControl, ActivityIndicator, Platform, useWindowDimensions } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { ShoppingBag, Plus, Lock, PackageOpen, Clock, ChevronRight, UserCheck, AlertCircle } from 'lucide-react-native';

import useInventory from '../../hooks/useInventory';
import { CommercePageHeader, CommerceToolbar } from '../CommercePage';
import useAdminUsers from '../../hooks/useAdminUsers';
import useAppStore from '../../store/useAppStore';
import { usesCoolifyAccounts } from '../../services/coolifyAccount';
import { useThemeColors, spacing, borderRadius, typography, buttonLabelAlignment } from '../../theme/theme';
import { formatDate } from '../../utils/helpers';
import PressableScale from '../PressableScale';
import StatusBadge from '../StatusBadge';
import { getProduceImageSource } from '../../utils/produceImages';

function InventoryCard({ item, onPress, themeColors, styles }) {
  const inStock = Number(item.quantity) > 0;
  const state = !inStock ? 'Out of stock' : item.is_listed ? 'Listed' : 'Unlisted';
  return <PressableScale accessibilityRole="button" accessibilityLabel={'Manage inventory item ' + (item.name || item.title)} style={styles.cardWrap} onPress={onPress}>
    <View style={styles.stockCard}>
      <View style={styles.stockTop}>
        <SafeImage source={getProduceImageSource(item.name || item.title, item.category, item.image_url)} style={styles.stockThumb} resizeMode="cover" />
        <View style={styles.stockCopy}><Text style={styles.stockTitle} numberOfLines={2}>{item.name || item.title || 'Untitled produce'}</Text><Text style={styles.stockCaption} numberOfLines={1}>{[item.category || 'Produce', item.farmer_name].filter(Boolean).join(' · ')}</Text></View>
      </View>
      <View style={styles.stockNumbers}>
        <View style={styles.stockNumber}><Text style={styles.stockCaption}>Available</Text><Text style={styles.stockValue}>{item.quantity} {item.unit || 'units'}</Text></View>
        <View style={styles.stockNumber}><Text style={styles.stockCaption}>Unit price</Text><Text style={styles.stockValue}>₹{item.price_per_unit}<Text style={styles.stockCaption}> /{item.unit || 'unit'}</Text></Text></View>
      </View>
      <View style={styles.stockFooter}>
        <Text style={[styles.stockState, { color: inStock && item.is_listed ? themeColors.primary : themeColors.textSecondary }]}>{state}</Text>
        <View style={styles.stockManage}><Text style={styles.stockManageText}>{item.is_listed ? 'Manage listing' : 'Prepare listing'}</Text><ChevronRight size={15} color={themeColors.primary} /></View>
      </View>
    </View>
  </PressableScale>;
}

export default function InventoryWorkspace({ section = 'available' }) {
  const router = useRouter();
  const { inventory, loading, error, fetchInventory, refreshInventory } = useInventory();
  const { users: adminUsers } = useAdminUsers();
  const user = useAppStore((state) => state.user);
  const adminSelectedFarmerId = useAppStore((state) => state.adminSelectedFarmerId);
  const [reloadRevision, setReloadRevision] = useState(0);
  const [search, setSearch] = useState('');
  const [stockFilter, setStockFilter] = useState(section === 'available' ? 'in-stock' : 'all');
  const searchTerm = search.trim().toLowerCase();
  const { width } = useWindowDimensions();
  const isMobile = width < 768;
  const themeColors = useThemeColors();
  const styles = useMemo(() => createStyles(themeColors, isMobile), [themeColors, isMobile]);

  useEffect(() => {
    if (!usesCoolifyAccounts && (user?.role === 'farmer' || user?.role === 'admin')) {
      const unsubscribe = fetchInventory();
      return () => {
        if (typeof unsubscribe === 'function') unsubscribe();
      };
    }
  }, [fetchInventory, reloadRevision, user?.id, user?.role]);

  useFocusEffect(useCallback(() => {
    if (usesCoolifyAccounts) return fetchInventory();
  }, [fetchInventory]));

  const navigateToEdit = (itemId = null) => {
    if (itemId) {
      router.push(`/(tabs)/inventory/edit?inventoryId=${encodeURIComponent(itemId)}&returnTo=${section}`);
    } else {
      router.push('/(tabs)/inventory/edit?returnTo=' + section);
    }
  };

  const onRefresh = () => {
    if (refreshInventory) return refreshInventory();
    setReloadRevision(revision => revision + 1);
  };

  const scopedInventory = useMemo(() => {
    let items = inventory;

    if (user?.role === 'admin' && adminSelectedFarmerId) {
      items = items.filter((i) => i.farmer_id === adminSelectedFarmerId);
    }

    if (user?.role === 'admin') {
      return items.map((item) => {
        const farmer = adminUsers.find((u) => u.id === item.farmer_id);
        return {
          ...item,
          farmer_name: farmer?.farm_name || farmer?.name || 'Unknown Farmer',
        };
      });
    }

    return items;
  }, [inventory, user, adminSelectedFarmerId, adminUsers]);

  const listedCount = scopedInventory.filter(item => item.is_listed === true).length;
  const availableCount = scopedInventory.length - listedCount;
  const canPublishExistingStock = section === 'listed' && availableCount > 0;
  const filteredInventory = selectInventorySection(scopedInventory, section, stockFilter, search);
  const sectionItems = selectInventorySection(scopedInventory, section);
  const inStockCount = sectionItems.filter(item => Number.isFinite(item.quantity) && item.quantity > 0).length;
  const outOfStockCount = sectionItems.filter(item => Number.isFinite(item.quantity) && item.quantity <= 0).length;
  const filtersApplied = Boolean(searchTerm || stockFilter !== (section === 'available' ? 'in-stock' : 'all'));

  if (user?.role !== 'farmer' && (usesCoolifyAccounts || user?.role !== 'admin')) {
    return (
      <View style={styles.restrictedContainer}>
        <View style={styles.restrictedIconCircle}>
          <Lock size={32} color={themeColors.warning} />
        </View>
        <Text style={styles.emptyTitle}>Access Restricted</Text>
        <Text style={styles.emptySubtitle}>
          {usesCoolifyAccounts ? 'Sign in as a Farmer to manage inventory and publish harvest batches.'
            : 'Inventory management and harvest batch publishing are available exclusively for registered farmers and administrators.'}
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <FlatList
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <>
            <CommercePageHeader title="Inventory" subtitle={section === 'listed' ? 'Manage produce published on Marketplace.' : 'Prepare unlisted harvests for Marketplace.'} meta={section === 'listed' ? listedCount + ' published batches' : availableCount + ' unlisted batches'} actionLabel="Add stock" onAction={() => navigateToEdit()} actionIcon={<Plus size={16} color={themeColors.background} />} primary />

            {user?.role !== 'admin' && canOpenMarketOrders(user?.role) && <PressableScale accessibilityRole="button" style={[styles.emptyBtn, { alignSelf: 'flex-start', marginBottom: spacing.md }]} onPress={() => router.push('/orders')}><ShoppingBag size={16} color={themeColors.adapt('#FFFFFF', themeColors.text)} /><Text style={styles.emptyBtnText}>Customer orders</Text></PressableScale>}
            <InventorySectionTabs selected={section} availableCount={availableCount} listedCount={listedCount} onSelect={next => router.replace(inventorySectionHref(next))} />
            <CommerceToolbar search={search} onSearch={setSearch} searchLabel={section === 'listed' ? 'Search listed items' : 'Search available stock'} filters={[{ key: 'all', label: section === 'listed' ? 'All listed' : 'All unlisted', count: sectionItems.length }, { key: 'in-stock', label: 'In stock', count: inStockCount }, { key: 'out-of-stock', label: 'Out of stock', count: outOfStockCount }]} selected={stockFilter} onSelect={setStockFilter} resultLabel={loading && !inventory.length ? 'Loading inventory…' : filteredInventory.length + ' batches'} />

            {/* Error Message */}
            {error ? (
              <View style={styles.errorBanner}>
                <AlertCircle size={15} color={themeColors.danger} />
                <Text accessibilityRole="alert" style={styles.errorText}>{error}</Text>
                <PressableScale accessibilityRole="button" disabled={loading} style={styles.retryBtn} onPress={onRefresh}>
                  <Text style={styles.retryBtnText}>Try again</Text>
                </PressableScale>
              </View>
            ) : null}

            {/* Loading Indicator */}
            {loading && filteredInventory.length === 0 ? (
              <View style={styles.loadingContainer}>
                <ActivityIndicator size="small" color={themeColors.primary} />
                <Text style={styles.loadingText}>Fetching inventory batches...</Text>
              </View>
            ) : null}
          </>
        }
        data={filteredInventory}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <InventoryCard
            item={item}
            onPress={() => navigateToEdit(item.id)}
            themeColors={themeColors}
            styles={styles}
          />
        )}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={loading}
            onRefresh={onRefresh}
            tintColor={themeColors.primary}
            colors={[themeColors.primary]}
          />
        }
        ListEmptyComponent={
          !loading && !error ? (
            <View style={styles.emptyContainer}>
              <View style={styles.emptyIconCircle}>
                <PackageOpen size={36} color={themeColors.textSecondary} />
              </View>
              <Text style={styles.emptyTitle}>{filtersApplied ? 'No matching batches' : sectionItems.length ? 'No in-stock batches' : section === 'listed' ? 'No listed items yet' : 'No unlisted stock yet'}</Text>
              <Text style={styles.emptySubtitle}>{filtersApplied ? 'Try a different search or stock filter.' : sectionItems.length ? 'Use Out of stock to restock existing batches.' : canPublishExistingStock ? 'Publish a batch from Available stock to see it here.' : 'Add a harvest batch, then publish it when ready.'}</Text>
              <PressableScale accessibilityRole="button" style={styles.emptyBtn} onPress={() => {
                if (filtersApplied) { setSearch(''); setStockFilter(section === 'available' ? 'in-stock' : 'all'); }
                else if (sectionItems.length) setStockFilter('out-of-stock');
                else if (canPublishExistingStock) router.replace('/inventory');
                else navigateToEdit();
              }}>
                <Text style={styles.emptyBtnText}>{filtersApplied ? 'Clear filters' : sectionItems.length ? 'View out of stock' : canPublishExistingStock ? 'Open available stock' : 'Add first batch'}</Text>
              </PressableScale>
            </View>
          ) : null
        }
      />
    </View>
  );
}

const createStyles = (theme, isMobile = false) =>
  StyleSheet.create({
    stockCard: { flexDirection: isMobile ? 'column' : 'row', alignItems: isMobile ? 'stretch' : 'center', gap: 16, padding: spacing.md, borderWidth: 1, borderColor: theme.border, borderRadius: borderRadius.lg, backgroundColor: theme.surface, minWidth: 0, maxWidth: '100%' },
    stockTop: { flexDirection: 'row', alignItems: 'center', gap: 12, minWidth: 0, flex: isMobile ? undefined : 1 },
    stockThumb: { width: 64, height: 64, borderRadius: borderRadius.sm, backgroundColor: theme.surfaceLight },
    stockCopy: { flex: 1, minWidth: 0, gap: 5 },
    stockTitle: { fontSize: 16, lineHeight: 22, fontWeight: '600', color: theme.text, flexShrink: 1 },
    stockCaption: { fontSize: 12, lineHeight: 18, color: theme.textSecondary, flexShrink: 1 },
    stockNumbers: { flexDirection: 'row', gap: 16, minWidth: 0, flexBasis: isMobile ? 'auto' : 200, maxWidth: '100%' },
    stockNumber: { flex: 1, minWidth: 0, gap: 3 },
    stockValue: { fontSize: 15, lineHeight: 22, fontWeight: '600', color: theme.text, flexShrink: 1 },
    stockFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, minWidth: 0, flexBasis: isMobile ? 'auto' : 200, borderTopWidth: isMobile ? 1 : 0, borderTopColor: theme.border, paddingTop: isMobile ? 12 : 0 },
    stockState: { fontSize: 12, fontWeight: '600', flexShrink: 1, backgroundColor: theme.surfaceLight, paddingHorizontal: 10, paddingVertical: 6, borderRadius: borderRadius.full, overflow: 'hidden' },
    stockManage: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44, paddingHorizontal: 10, borderRadius: borderRadius.md, backgroundColor: theme.surfaceLight },
    stockManageText: { fontSize: 13, fontWeight: '600', color: theme.primary },
    container: {
      flex: 1,
      backgroundColor: theme.background,
    },
    listContent: {
      paddingHorizontal: isMobile ? 16 : spacing.lg,
      paddingTop: isMobile ? 16 : spacing.lg,
      paddingBottom: isMobile ? 70 : 48,
      width: '100%',
      maxWidth: 1200,
      alignSelf: 'center',
    },
    header: {
      marginBottom: spacing.lg,
    },
    headerBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: theme.adapt('rgba(16, 185, 129, 0.12)', theme.primaryGlow),
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 9999,
      borderWidth: 1,
      borderColor: theme.adapt('rgba(16, 185, 129, 0.25)', theme.border),
      alignSelf: 'flex-start',
      marginBottom: 8,
    },
    headerBadgeText: {
      fontSize: 12,
      fontWeight: '800',
      letterSpacing: 0.8,
      color: theme.adapt('#34D399', theme.primaryLight),
    },
    title: {
      fontSize: 28,
      fontWeight: '800',
      color: theme.adapt('#F8FAF8', theme.text),
      letterSpacing: -0.8,
    },
    subtitle: {
      fontSize: 15,
      color: theme.adapt('#9CB0A2', theme.textSecondary),
      marginTop: 4,
      lineHeight: 20,
    },
    heroBanner: {
      marginBottom: spacing.lg,
      height: 130,
      borderRadius: borderRadius.lg,
      overflow: 'hidden',
      position: 'relative',
      borderWidth: 1,
      borderColor: theme.adapt('rgba(52, 211, 153, 0.25)', theme.border),
    },
    heroBannerImage: {
      width: '100%',
      height: '100%',
    },
    heroBannerOverlay: {
      position: 'absolute',
      left: 0,
      right: 0,
      top: 0,
      bottom: 0,
    },
    heroBannerContent: {
      position: 'absolute',
      left: spacing.lg,
      right: spacing.lg,
      bottom: spacing.md,
    },
    heroPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: theme.adapt('rgba(16, 185, 129, 0.2)', theme.primaryGlow),
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 9999,
      alignSelf: 'flex-start',
      marginBottom: 6,
      borderWidth: 1,
      borderColor: 'rgba(52, 211, 153, 0.35)',
    },
    heroPillText: {
      fontSize: 12,
      fontWeight: '800',
      color: theme.adapt('#34D399', theme.primaryLight),
      letterSpacing: 0.6,
    },
    heroBannerTitle: {
      fontSize: 18,
      fontWeight: '800',
      color: theme.adapt('#F8FAF8', theme.text),
      letterSpacing: -0.3,
    },
    heroBannerSub: {
      fontSize: 13,
      color: theme.primaryLight,
      marginTop: 2,
      fontWeight: '500',
    },
    searchContainer: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: theme.adapt('#191C1E', theme.surface),
      marginBottom: spacing.md,
      paddingHorizontal: spacing.md,
      borderRadius: borderRadius.lg,
      borderWidth: 1,
      borderColor: theme.adapt('rgba(52, 211, 153, 0.22)', theme.border),
      gap: spacing.sm,
      ...Platform.select({
        web: {
          boxShadow: '0 4px 16px rgba(0, 0, 0, 0.25)',
        },
      }),
    },
    searchInput: {
      flex: 1,
      minWidth: 0,
      paddingVertical: spacing.md,
      ...typography.body,
      color: theme.text,
    },
    clearSearch: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    statsRow: {
      flexWrap: 'wrap',
      flexDirection: 'row',
      gap: spacing.sm,
      marginBottom: spacing.md,
    },
    statCard: {
      flex: 1,
      flexBasis: isMobile ? '44%' : '20%',
      minWidth: 0,
      backgroundColor: theme.adapt('#191C1E', theme.surface),
      borderRadius: 14,
      padding: spacing.md,
      borderWidth: 1,
      borderColor: theme.adapt('rgba(52, 211, 153, 0.22)', theme.border),
      ...Platform.select({
        web: {
          boxShadow: '0 4px 16px rgba(0, 0, 0, 0.25)',
        },
      }),
    },
    statCardTop: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      marginBottom: 4,
    },
    statLabel: {
      minWidth: 0,
      flexShrink: 1,
      fontSize: 12,
      color: theme.textMuted,
      fontWeight: '600',
    },
    statValue: {
      fontSize: 22,
      fontWeight: '800',
      color: theme.text,
      letterSpacing: -0.5,
    },
    addBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      backgroundColor: theme.action,
      paddingVertical: 14,
      borderRadius: borderRadius.lg,
      marginBottom: spacing.lg,
      ...Platform.select({
        web: {
          boxShadow: '0 4px 12px rgba(10, 77, 60, 0.25)',
        },
        default: {
          shadowColor: theme.primary,
          shadowOffset: { width: 0, height: 3 },
          shadowOpacity: 0.3,
          shadowRadius: 6,
          elevation: 3,
        },
      }),
    },
    addBtnText: {
      ...buttonLabelAlignment,
      ...typography.body,
      color: theme.actionText,
      fontWeight: '700',
      letterSpacing: 0.2,
    },
    errorBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      backgroundColor: theme.danger + '15',
      padding: spacing.md,
      borderRadius: borderRadius.md,
      marginBottom: spacing.md,
      borderWidth: 1,
      borderColor: theme.danger + '30',
    },
    errorText: {
      ...typography.bodySmall,
      color: theme.danger,
      flex: 1,
    },
    retryBtn: {
      minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.sm,
      backgroundColor: theme.action, borderRadius: borderRadius.sm,
    },
    retryBtnText: { ...typography.caption, ...buttonLabelAlignment, color: theme.actionText, fontWeight: '700' },
    loadingContainer: {
      alignItems: 'center',
      padding: spacing.xl,
      gap: spacing.sm,
    },
    loadingText: {
      ...typography.bodySmall,
      color: theme.textSecondary,
    },
    cardWrap: {
      marginBottom: spacing.md,
    },
    card: {
      backgroundColor: theme.adapt('#191C1E', theme.surface),
      borderRadius: borderRadius.xl,
      borderWidth: 1,
      borderColor: theme.adapt('rgba(52, 211, 153, 0.22)', theme.border),
      overflow: 'hidden',
      ...Platform.select({
        web: {
          boxShadow: '0 4px 16px rgba(0, 0, 0, 0.25)',
        },
      }),
    },
    cardMainRow: {
      flexDirection: 'row',
      alignItems: 'center',
      padding: isMobile ? 12 : spacing.md,
      gap: isMobile ? 12 : spacing.md,
    },
    cardThumbWrap: {
      width: isMobile ? 74 : 84,
      height: isMobile ? 74 : 84,
      borderRadius: borderRadius.md,
      overflow: 'hidden',
      position: 'relative',
      backgroundColor: theme.adapt('#151719', theme.surfaceMuted),
      borderWidth: 1,
      borderColor: theme.adapt('rgba(52, 211, 153, 0.2)', theme.border),
    },
    cardThumb: {
      width: '100%',
      height: '100%',
    },
    thumbBadgeWrap: {
      position: 'absolute',
      bottom: 4,
      left: 4,
      right: 4,
    },
    cardContent: {
      flex: 1,
      justifyContent: 'center',
    },
    cardMetricsInline: {
      flexDirection: 'row',
      alignItems: 'center',
      marginTop: 6,
      flexWrap: 'wrap',
      gap: 6,
    },
    metricItem: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    metricBullet: {
      color: '#4B5563',
      fontSize: 13,
    },
    cardHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
      padding: spacing.lg,
      paddingBottom: spacing.sm,
    },
    cardTitleBlock: {
      flex: 1,
      marginRight: spacing.md,
    },
    categoryRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginBottom: 6,
    },
    categoryPill: {
      backgroundColor: theme.surfaceLight,
      paddingHorizontal: 8,
      paddingVertical: 2,
      borderRadius: borderRadius.full,
      borderWidth: 1,
      borderColor: theme.border,
    },
    categoryText: {
      fontSize: 12,
      fontWeight: '600',
      color: theme.textSecondary,
      textTransform: 'uppercase',
      letterSpacing: 0.4,
    },
    farmerPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: theme.surfaceLight,
      paddingHorizontal: 8,
      paddingVertical: 2,
      borderRadius: borderRadius.full,
    },
    farmerText: {
      fontSize: 12,
      color: theme.textSecondary,
      fontWeight: '500',
    },
    cardTitle: {
      ...typography.h3,
      color: theme.text,
      fontWeight: '700',
    },
    cardBody: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
      backgroundColor: theme.surfaceLight + '50',
      borderTopWidth: 1,
      borderBottomWidth: 1,
      borderColor: theme.borderLight,
    },
    metricBlock: {
      flex: 1,
    },
    metricDivider: {
      width: 1,
      height: 32,
      backgroundColor: theme.border,
      marginHorizontal: spacing.md,
    },
    metricLabel: {
      ...typography.caption,
      color: theme.textMuted,
      marginBottom: 2,
    },
    metricValue: {
      fontSize: 18,
      fontWeight: '700',
      color: theme.text,
    },
    metricUnit: {
      fontSize: 13,
      fontWeight: '500',
      color: theme.textSecondary,
    },
    cardFooter: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.sm,
    },
    dateRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
    },
    cardDate: {
      ...typography.caption,
      color: theme.textMuted,
    },
    editActionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 2,
    },
    cardEdit: {
      ...typography.caption,
      color: theme.primary,
      fontWeight: '700',
    },
    emptyContainer: {
      alignItems: 'center',
      padding: spacing.xxl,
      marginTop: spacing.xl,
    },
    emptyIconCircle: {
      width: 72,
      height: 72,
      borderRadius: 36,
      backgroundColor: theme.surfaceLight,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: spacing.md,
      borderWidth: 1,
      borderColor: theme.border,
    },
    emptyTitle: {
      ...typography.h2,
      color: theme.text,
      marginBottom: 4,
    },
    emptySubtitle: {
      ...typography.body,
      color: theme.textSecondary,
      textAlign: 'center',
      lineHeight: 20,
      maxWidth: 340,
      marginBottom: spacing.lg,
    },
    emptyBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: theme.action,
      paddingHorizontal: spacing.lg,
      paddingVertical: 12,
      borderRadius: borderRadius.md,
    },
    emptyBtnText: {
      ...buttonLabelAlignment,
      ...typography.bodySmall,
      color: theme.actionText,
      fontWeight: '700',
    },
    restrictedContainer: {
      flex: 1,
      backgroundColor: theme.background,
      alignItems: 'center',
      justifyContent: 'center',
      padding: spacing.xxl,
    },
    restrictedIconCircle: {
      width: 64,
      height: 64,
      borderRadius: 32,
      backgroundColor: theme.warning + '15',
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: spacing.md,
    },
  });
