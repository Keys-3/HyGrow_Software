import SafeImage from '../../../src/components/SafeImage';
import React, { useState, useMemo } from 'react';
import { View, Text, StyleSheet, FlatList, RefreshControl, ActivityIndicator, Platform, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { Lock, ShoppingBag, ChevronRight, RefreshCw, AlertCircle, ClipboardList } from 'lucide-react-native';

import useOrders from '../../../src/hooks/useOrders';
import useCoolifyOrders from '../../../src/hooks/useCoolifyOrders';
import { usesCoolifyAccounts } from '../../../src/services/coolifyAccount';
import { useNavigationTransition } from '../../../src/components/transitions/ScreenTransitionProvider';
import useAdminUsers from '../../../src/hooks/useAdminUsers';
import useAppStore from '../../../src/store/useAppStore';
import { useThemeColors, spacing, borderRadius, typography, buttonLabelAlignment } from '../../../src/theme/theme';
import { formatDate } from '../../../src/utils/helpers';
import { getProduceImageSource } from '../../../src/utils/produceImages';
import PressableScale from '../../../src/components/PressableScale';
import StatusBadge from '../../../src/components/StatusBadge';
import { CommercePageHeader, CommerceToolbar } from '../../../src/components/CommercePage';

const getStatusBadgeType = (status) => {
  switch (status) {
    case 'delivered':
      return 'success';
    case 'confirmed':
    case 'processing':
    case 'shipped':
    case 'out_for_delivery':
      return 'info';
    case 'pending':
      return 'warning';
    case 'cancelled':
      return 'danger';
    default:
      return 'neutral';
  }
};

function OrderCard({ order, onPress, styles: propStyles }) {
  const themeColors = useThemeColors();
  const fallbackStyles = useMemo(() => createStyles(themeColors), [themeColors]);
  const styles = propStyles || fallbackStyles;
  const items = order.items || [];
  const first = items[0];
  const payment = order.payment_method === 'ONLINE' ? 'Online payment' : order.payment_method === 'UPI' ? 'UPI' : order.payment_method === 'COD' ? 'Cash on delivery' : 'Payment details in order';
  return <PressableScale accessibilityRole="button" accessibilityLabel={'View order ' + order.id} style={styles.cardWrap} onPress={onPress}>
    <View style={styles.compactCard}>
      <View style={styles.compactTop}>
        <View style={styles.orderIdentity}><View style={styles.orderMark}><ClipboardList size={20} color={themeColors.primary} /></View><View style={styles.compactHeading}><Text style={styles.compactOrderId}>Order #{order.id?.slice(0, 8).toUpperCase()}</Text><Text style={styles.compactMeta}>{formatDate(order.created_at)}</Text></View></View>
        <StatusBadge label={(order.status || 'pending').replace(/_/g, ' ')} status={getStatusBadgeType(order.status)} size="sm" />
      </View>
      <View style={styles.compactItems}>
        {first && <SafeImage source={getProduceImageSource(first.product_name, first.category, first.image_url)} style={styles.compactThumb} resizeMode="cover" />}
        <View style={styles.compactHeading}>
          <Text style={styles.compactItemName} numberOfLines={2}>{first?.product_name || 'Produce order'}{items.length > 1 ? ' + ' + (items.length - 1) + ' more' : ''}</Text>
          <Text style={styles.compactMeta}>{items.length} item{items.length === 1 ? '' : 's'} · {payment}</Text>
        </View>
      </View>
      {(order.buyer_name || order.seller_name) && <Text style={styles.compactMeta} numberOfLines={2}>{[order.buyer_name && 'Buyer: ' + order.buyer_name, order.seller_name && 'Grower: ' + order.seller_name].filter(Boolean).join(' · ')}</Text>}
      <View style={styles.compactBottom}>
        <View style={styles.compactHeading}><Text style={styles.compactMeta}>Order total</Text><Text style={styles.compactTotal}>{Number.isFinite(order.total_amount) ? '₹' + order.total_amount.toFixed(2) : 'Total unavailable'}</Text></View>
        <View style={styles.compactLink}><Text style={styles.compactLinkText}>View order</Text><ChevronRight size={16} color={themeColors.primary} /></View>
      </View>
    </View>
  </PressableScale>;
}

function LegacyOrdersScreen() {
  const ordersState = useOrders();
  const { users: adminUsers } = useAdminUsers();
  return <OrdersScreen ordersState={ordersState} adminUsers={adminUsers} />;
}

function CoolifyOrdersScreen() {
  const ordersState = useCoolifyOrders();
  return <OrdersScreen ordersState={ordersState} />;
}

export default function OrdersRoute() {
  return usesCoolifyAccounts ? <CoolifyOrdersScreen /> : <LegacyOrdersScreen />;
}

const noAdminUsers = [];

function OrdersScreen({ ordersState, adminUsers = noAdminUsers }) {
  const router = useRouter();
  const navigateWithTransition = useNavigationTransition();
  const { width } = useWindowDimensions();
  const isMobile = width < 768;
  const themeColors = useThemeColors();
  const styles = useMemo(() => createStyles(themeColors, isMobile), [themeColors, isMobile]);
  const { orders, loading, error, fetchOrders } = ordersState;
  const user = useAppStore((state) => state.user);
  const adminSelectedFarmerId = useAppStore((state) => state.adminSelectedFarmerId);
  const adminSelectedCustomerId = useAppStore((state) => state.adminSelectedCustomerId);
  const [search, setSearch] = useState('');
  const [selectedStatus, setSelectedStatus] = useState('all');
  const searchTerm = search.trim().toLowerCase();
  const filtersApplied = Boolean(searchTerm || selectedStatus !== 'all');
  const isSeller = user?.role === 'farmer';
  const dispatchStatus = 'out_for_delivery';
  const refreshOrders = () => fetchOrders(true);

  const navigateToDetail = (orderId) => {
    router.push(`/(tabs)/orders/${orderId}`);
  };

  const STATUS_TABS = [
    { key: 'all', label: 'All' },
    { key: 'pending', label: 'Pending' },
    { key: 'confirmed', label: 'Confirmed' },
    { key: 'processing', label: 'Processing' },
    { key: dispatchStatus, label: 'Out for delivery' },
    { key: 'delivered', label: 'Delivered' },
    { key: 'cancelled', label: 'Cancelled' },
    ...(!usesCoolifyAccounts ? [{ key: 'returned', label: 'Returned' }] : []),
  ];

  const filteredOrders = useMemo(() => {
    let items = orders;

    // Search filter
    if (searchTerm) {
      items = items.filter((o) => {
        const orderIdMatch = (o.id || '').toLowerCase().includes(searchTerm);
        const buyerNameMatch = (o.buyer_name || '').toLowerCase().includes(searchTerm);
        const sellerNameMatch = (o.seller_name || '').toLowerCase().includes(searchTerm);
        const itemMatch = o.items?.some(item => item.product_name?.toLowerCase().includes(searchTerm));
        return orderIdMatch || buyerNameMatch || sellerNameMatch || itemMatch;
      });
    }

    // Status filter
    if (selectedStatus !== 'all') {
      items = items.filter((o) => {
        const status = (o.status || 'pending').toLowerCase();
        return (status === 'shipped' ? 'out_for_delivery' : status) === selectedStatus;
      });
    }

    if (user?.role === 'admin') {
      if (adminSelectedFarmerId) {
        items = items.filter(
          (o) =>
            o.seller_id === adminSelectedFarmerId ||
            (o.items && o.items.some((i) => i.seller_id === adminSelectedFarmerId))
        );
      }
      if (adminSelectedCustomerId) {
        items = items.filter((o) => o.customer_id === adminSelectedCustomerId);
      }
    }

    if (user?.role === 'admin') {
      return items.map((o) => {
        const sellerId =
          o.seller_id || (o.items && o.items.length > 0 ? o.items[0].seller_id : null);
        const buyer = adminUsers.find((u) => u.id === o.customer_id);
        const seller = adminUsers.find((u) => u.id === sellerId);
        return {
          ...o,
          buyer_name: buyer ? buyer.farm_name || buyer.name : 'Unknown Buyer',
          seller_name: seller ? seller.farm_name || seller.name : 'Unknown Seller',
        };
      });
    }

    return items;
  }, [orders, user, adminSelectedFarmerId, adminSelectedCustomerId, adminUsers, searchTerm, selectedStatus]);

  if (!user) {
    return (
      <View style={styles.restrictedContainer}>
        <View style={styles.restrictedIconCircle}>
          <Lock size={32} color={themeColors.warning} />
        </View>
        <Text style={styles.emptyTitle}>Sign in to view orders</Text>
        <Text style={styles.emptySubtitle}>
          Log into your verified HyGrow account to manage live orders, view dispatch receipts, and track shipments.
        </Text>
        <PressableScale style={styles.shopBtn} onPress={() => navigateWithTransition('/login', 'Sign In', 'section')}>
          <Text style={styles.shopBtnText}>Sign In</Text>
        </PressableScale>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <FlatList
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <>
            <CommercePageHeader title="Orders" subtitle={user.role === 'admin' ? 'Review orders and manage fulfillment.' : isSeller ? 'Manage incoming orders for your produce.' : 'Track your purchases and delivery.'} actionLabel="Refresh" onAction={refreshOrders} busy={loading} actionIcon={<RefreshCw size={16} color={themeColors.primary} />} />
            <CommerceToolbar search={search} onSearch={setSearch} searchLabel="Search orders, produce or people" filters={STATUS_TABS} selected={selectedStatus} onSelect={setSelectedStatus} resultLabel={loading && !orders.length ? 'Loading orders…' : filteredOrders.length + ' orders'} />

            {/* Error Message */}
            {error ? (
              <View style={styles.errorContainer}>
                <AlertCircle size={16} color={themeColors.danger} />
                <Text accessibilityRole="alert" style={styles.errorText}>{error}</Text>
                <PressableScale accessibilityRole="button" style={styles.retryBtn} onPress={refreshOrders}>
                  <Text style={styles.retryBtnText}>Retry</Text>
                </PressableScale>
              </View>
            ) : null}

            {/* Loading Indicator */}
            {loading && orders.length === 0 ? (
              <View style={styles.loadingContainer}>
                <ActivityIndicator size="small" color={themeColors.primary} />
                <Text style={styles.loadingText}>Loading orders...</Text>
              </View>
            ) : null}
          </>
        }
        data={filteredOrders}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <OrderCard order={item} onPress={() => navigateToDetail(item.id)} styles={styles} />
        )}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={loading}
            onRefresh={refreshOrders}
            tintColor={themeColors.primary}
            colors={[themeColors.primary]}
          />
        }
        ListEmptyComponent={
          !loading && !error ? (
            <View style={styles.emptyContainer}>
              <View style={styles.emptyIconCircle}>
                <ShoppingBag size={36} color={themeColors.textSecondary} />
              </View>
              <Text style={styles.emptyTitle}>{filtersApplied ? 'No matching orders' : 'No orders yet'}</Text>
              <Text style={styles.emptySubtitle}>
                {filtersApplied
                  ? 'Try a different order status or search.'
                  : usesCoolifyAccounts && isSeller ? 'Orders for your published produce appear here.' : 'Orders placed through the marketplace will be tracked and displayed here.'}
              </Text>
              <PressableScale accessibilityRole="button" style={styles.shopBtn} onPress={filtersApplied ? () => {
                setSearch('');
                setSelectedStatus('all');
              } : isSeller ? () => router.push('/inventory/listed')
                : () => navigateWithTransition('/market', 'Marketplace', 'tab')}>
                <Text style={styles.shopBtnText}>{filtersApplied ? 'Clear filters' : isSeller ? 'Manage listings' : 'Browse marketplace'}</Text>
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
    orderIdentity: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1, minWidth: 0 },
    orderMark: { width: 40, height: 40, borderRadius: 12, backgroundColor: theme.surfaceLight, alignItems: 'center', justifyContent: 'center' },
    compactCard: { minWidth: 0, maxWidth: '100%', backgroundColor: theme.surface, borderColor: theme.border, borderWidth: 1, borderRadius: borderRadius.lg, padding: spacing.md, gap: 12 },
    compactTop: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center', minWidth: 0 },
    compactHeading: { flex: 1, minWidth: 0, gap: 4 },
    compactOrderId: { fontSize: 14, fontWeight: '700', color: theme.text, flexShrink: 1 },
    compactMeta: { fontSize: 12, lineHeight: 18, color: theme.textSecondary, flexShrink: 1, minWidth: 0 },
    compactItems: { flexDirection: 'row', alignItems: 'center', gap: 12, minWidth: 0 },
    compactThumb: { width: 56, height: 56, borderRadius: borderRadius.sm, backgroundColor: theme.surfaceLight },
    compactItemName: { fontSize: 15, lineHeight: 21, fontWeight: '600', color: theme.text, flexShrink: 1 },
    compactBottom: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, minWidth: 0, paddingTop: 12, borderTopWidth: 1, borderTopColor: theme.border },
    compactTotal: { fontSize: 18, fontWeight: '700', color: theme.text, flexShrink: 1 },
    compactLink: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44, paddingHorizontal: 12, borderRadius: borderRadius.md, backgroundColor: theme.surfaceLight },
    compactLinkText: { fontSize: 13, fontWeight: '600', color: theme.primary },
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
    filterTabsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.xs,
      marginBottom: spacing.lg,
    },
    filterChip: {
      minHeight: 44,
      justifyContent: 'center',
      paddingHorizontal: spacing.md,
      paddingVertical: 8,
      borderRadius: borderRadius.full,
      backgroundColor: theme.adapt('#191C1E', theme.surface),
      borderWidth: 1,
      borderColor: theme.adapt('rgba(52, 211, 153, 0.22)', theme.border),
    },
    filterChipActive: {
      backgroundColor: theme.secondary,
      borderColor: theme.adapt('#10B981', theme.borderActive),
    },
    filterChipText: {
      ...typography.caption,
      color: theme.textSecondary,
      fontWeight: '600',
    },
    filterChipTextActive: {
      color: theme.adapt('#0B130E', theme.actionText),
      fontWeight: '800',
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
    cardHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
      padding: isMobile ? 14 : spacing.lg,
      paddingBottom: spacing.sm,
    },
    orderIdGroup: {
      gap: 4,
    },
    orderPill: {
      backgroundColor: theme.surfaceLight,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: borderRadius.sm,
      alignSelf: 'flex-start',
      borderWidth: 1,
      borderColor: theme.borderLight,
    },
    orderIdText: {
      fontSize: 14,
      fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }),
      fontWeight: '700',
      color: theme.text,
    },
    dateRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      marginTop: 2,
    },
    orderDate: {
      ...typography.caption,
      color: theme.textMuted,
    },
    partiesRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.md,
      paddingHorizontal: isMobile ? 14 : spacing.lg,
      paddingBottom: spacing.sm,
    },
    partyItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    partyLabel: {
      ...typography.caption,
      color: theme.textMuted,
    },
    partyName: {
      ...typography.caption,
      color: theme.text,
      fontWeight: '600',
    },
    divider: {
      height: 1,
      backgroundColor: theme.borderLight,
      marginHorizontal: isMobile ? 14 : spacing.lg,
    },
    cardBody: {
      padding: isMobile ? 14 : spacing.lg,
      paddingVertical: spacing.md,
      gap: 4,
    },
    itemsSummaryRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginBottom: 6,
    },
    itemsSummaryText: {
      ...typography.caption,
      color: theme.textSecondary,
      fontWeight: '600',
    },
    itemRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 6,
    },
    itemThumb: {
      width: 38,
      height: 38,
      borderRadius: borderRadius.sm,
      marginRight: spacing.sm,
      backgroundColor: theme.surfaceLight,
    },
    itemInfoWrap: {
      flex: 1,
      marginRight: spacing.sm,
    },
    itemName: {
      ...typography.bodySmall,
      color: theme.text,
      fontWeight: '600',
    },
    itemQty: {
      ...typography.caption,
      color: theme.textSecondary,
      marginTop: 2,
    },
    itemPrice: {
      ...typography.bodySmall,
      color: theme.primary,
      fontWeight: '700',
    },
    moreItems: {
      ...typography.caption,
      color: theme.primary,
      fontWeight: '600',
      marginTop: 4,
    },
    cardFooter: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      backgroundColor: theme.surfaceLight + '70',
      paddingHorizontal: isMobile ? 14 : spacing.lg,
      paddingVertical: spacing.md,
      borderTopWidth: 1,
      borderColor: theme.borderLight,
    },
    footerLeft: {
      gap: 2,
    },
    paymentMethodLabel: {
      fontSize: 12,
      color: theme.textMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      fontWeight: '600',
    },
    paymentBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      marginTop: 2,
    },
    paymentText: {
      ...typography.caption,
      color: theme.text,
      fontWeight: '600',
    },
    footerRight: {
      alignItems: 'flex-end',
      gap: 2,
    },
    totalLabel: {
      fontSize: 12,
      color: theme.textMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      fontWeight: '600',
    },
    totalAmount: {
      fontSize: 18,
      fontWeight: '800',
      color: theme.primary,
      letterSpacing: -0.5,
    },
    errorContainer: {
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
      minHeight: 44,
      justifyContent: 'center',
      backgroundColor: theme.action,
      paddingHorizontal: spacing.md,
      paddingVertical: 6,
      borderRadius: borderRadius.sm,
    },
    retryBtnText: {
      ...buttonLabelAlignment,
      ...typography.caption,
      color: theme.actionText,
      fontWeight: '700',
    },
    loadingContainer: {
      alignItems: 'center',
      padding: spacing.xl,
      gap: spacing.sm,
    },
    loadingText: {
      ...typography.bodySmall,
      color: theme.textSecondary,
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
    shopBtn: {
      backgroundColor: theme.action,
      paddingHorizontal: spacing.lg,
      paddingVertical: 12,
      borderRadius: borderRadius.md,
    },
    shopBtnText: {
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
