import SafeImage from '../../../src/components/SafeImage';
import { useState, useMemo } from 'react';
import { View, Text, StyleSheet, ScrollView, FlatList, RefreshControl, ActivityIndicator, Platform, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { Package, ShoppingBag, ChevronRight, RefreshCw, AlertCircle, ClipboardList } from 'lucide-react-native';

import useCoolifyOrders from '../../../src/hooks/useCoolifyOrders';
import { useNavigationTransition } from '../../../src/components/transitions/ScreenTransitionProvider';
import { useAccountWorkspace } from '../../../src/components/AccountWorkspace';
import useAppStore from '../../../src/store/useAppStore';
import { useThemeColors, displayFont, spacing, borderRadius, typography, buttonLabelAlignment } from '../../../src/theme/theme';
import { matchesOrderStatus } from '../../../src/utils/marketShop';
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
  const payment = 'Cash on delivery';
  return <PressableScale accessibilityRole="button" accessibilityLabel={'View order ' + order.id} style={styles.cardWrap} onPress={onPress}>
    <View style={styles.compactCard} {...(Platform.OS === 'web' && { dataSet: { hygrowPanel: 'true' } })}>
      <View style={styles.compactTop}>
        <View style={styles.orderIdentity}><View style={styles.orderMark}><ClipboardList size={20} color={themeColors.accent} /></View><View style={styles.compactHeading}><Text style={styles.compactOrderId}>Order #{order.id?.slice(0, 8).toUpperCase()}</Text><Text style={styles.compactMeta}>{formatDate(order.created_at)}</Text></View></View>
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
        <View style={styles.compactLink}><Text style={styles.compactLinkText}>View order</Text><ChevronRight size={16} color={themeColors.accent} /></View>
      </View>
    </View>
  </PressableScale>;
}

function CoolifyOrdersScreen() {
  const ordersState = useCoolifyOrders();
  return <OrdersScreen ordersState={ordersState} />;
}

export default function OrdersRoute() {
  const signedIn = useAppStore(state => state.isAuthenticated && !!state.user?.id);
  return signedIn ? <CoolifyOrdersScreen /> : <GuestOrders />;
}

function GuestOrders() {
  const router = useRouter();
  const theme = useThemeColors();
  const { width, fontScale } = useWindowDimensions();
  const narrow = width / fontScale < 440;
  const styles = useMemo(() => createStyles(theme, narrow), [theme, narrow]);
  const openAccount = pathname => router.push({ pathname, params: { shopping: 'orders' } });
  return <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.guestPage}>
    <View style={styles.guestPanel} testID="guest-orders">
      <View style={styles.packageMark}><Package size={32} color={theme.accent} /></View>
      <Text accessibilityRole="header" aria-level={1} style={styles.guestTitle}>Your orders</Text>
      <Text style={styles.guestHint}>Sign in to track deliveries and view past purchases.</Text>
      <View style={styles.guestActions} accessibilityRole="toolbar" aria-label="Order access">
        <PressableScale accessibilityRole="button" testID="orders-sign-in" onPress={() => openAccount('/login')}
          style={[styles.guestButton, { backgroundColor:theme.action }]}>
          <Text style={styles.shopBtnText}>Sign in</Text>
        </PressableScale>
        <PressableScale accessibilityRole="button" testID="orders-sign-up" onPress={() => openAccount('/signup')}
          style={[styles.guestButton, { borderWidth:1, borderColor:theme.borderStrong }]}>
          <Text style={[styles.shopBtnText, { color:theme.text }]}>Sign up</Text>
        </PressableScale>
      </View>
      <PressableScale accessibilityRole="button" style={styles.browseLink} onPress={() => router.navigate('/market')}>
        <Text style={{ color:theme.accent, fontWeight:'700' }}>Continue shopping</Text>
      </PressableScale>
    </View>
  </ScrollView>;
}

function OrdersScreen({ ordersState }) {
  const router = useRouter();
  const navigateWithTransition = useNavigationTransition();
  const { width } = useWindowDimensions();
  const isMobile = width < 768;
  const themeColors = useThemeColors();
  const styles = useMemo(() => createStyles(themeColors, isMobile), [themeColors, isMobile]);
  const { orders, loading, error, fetchOrders } = ordersState;
  const signedInUser = useAppStore((state) => state.user);
  const user = useAccountWorkspace()?.account ?? signedInUser;
  const [search, setSearch] = useState('');
  const [selectedStatus, setSelectedStatus] = useState('all');
  const searchTerm = search.trim().toLowerCase();
  const filtersApplied = Boolean(searchTerm || selectedStatus !== 'all');
  const isSeller = user?.role === 'farmer';
  const customer = signedInUser?.role === 'customer';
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
      items = items.filter(order => matchesOrderStatus(order.status, selectedStatus));
    }

    return items;
  }, [orders, searchTerm, selectedStatus]);

  return (
    <View style={styles.container}>
      <FlatList
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <>
            {customer ? <View style={{ flexDirection:'row', alignItems:'center', justifyContent:'space-between', marginBottom:14 }}>
              <Text accessibilityRole="header" aria-level={1} style={{ fontFamily:displayFont, fontSize:32, fontWeight:'700', color:themeColors.text }}>My orders</Text>
              <PressableScale accessibilityRole="button" accessibilityLabel="Refresh orders" onPress={refreshOrders}
                style={{ minHeight:44,minWidth:44, alignItems:'center', justifyContent:'center' }}><RefreshCw size={18} color={themeColors.accent} /></PressableScale>
            </View> : <CommercePageHeader title="Orders" subtitle={isSeller ? 'Manage incoming orders for your produce.' : 'See your order status and delivery details.'} actionLabel="Refresh" onAction={refreshOrders} busy={loading} actionIcon={<RefreshCw size={16} color={themeColors.accent} />} />}
            <CommerceToolbar search={search} onSearch={setSearch} searchLabel="Search orders, produce or people" filters={customer ? [STATUS_TABS[0], { key:'active', label:'In progress' }, STATUS_TABS[5], STATUS_TABS[6]] : STATUS_TABS} selected={selectedStatus} onSelect={setSelectedStatus} resultLabel={loading && !orders.length ? 'Loading orders…' : filteredOrders.length + (filteredOrders.length === 1 ? ' order' : ' orders')} />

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
                <ActivityIndicator size="small" color={themeColors.accent} />
                <Text style={styles.loadingText}>Loading orders…</Text>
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
                  : isSeller ? 'Orders for your published produce appear here.' : 'Orders placed through the marketplace will be tracked and displayed here.'}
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
    compactLinkText: { fontSize: 13, fontWeight: '600', color: theme.accent },
    container: {
      flex: 1,
      backgroundColor: 'transparent',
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
      backgroundColor: theme.primaryGlow,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 9999,
      borderWidth: 1,
      borderColor: theme.border,
      alignSelf: 'flex-start',
      marginBottom: 8,
    },
    headerBadgeText: {
      fontSize: 12,
      fontWeight: '800',
      letterSpacing: 0.8,
      color: theme.accent,
    },
    title: {
      fontSize: 28,
      fontWeight: '800',
      color: theme.adapt('#F8FAF8', theme.text),
      letterSpacing: -0.8,
    },
    subtitle: {
      fontSize: 15,
      color: theme.textSecondary,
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
      borderColor: theme.border,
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
      backgroundColor: theme.primaryGlow,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 9999,
      alignSelf: 'flex-start',
      marginBottom: 6,
      borderWidth: 1,
      borderColor: theme.borderStrong,
    },
    heroPillText: {
      fontSize: 12,
      fontWeight: '800',
      color: theme.accent,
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
      backgroundColor: theme.surface,
      marginBottom: spacing.md,
      paddingHorizontal: spacing.md,
      borderRadius: borderRadius.lg,
      borderWidth: 1,
      borderColor: theme.border,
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
      backgroundColor: theme.surface,
      borderWidth: 1,
      borderColor: theme.border,
    },
    filterChipActive: {
      backgroundColor: theme.action,
      borderColor: theme.action,
    },
    filterChipText: {
      ...typography.caption,
      color: theme.textSecondary,
      fontWeight: '600',
    },
    filterChipTextActive: {
      color: theme.actionText,
      fontWeight: '800',
    },
    cardWrap: {
      marginBottom: spacing.md,
    },
    card: {
      backgroundColor: theme.surface,
      borderRadius: borderRadius.xl,
      borderWidth: 1,
      borderColor: theme.border,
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
      borderColor: theme.border,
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
      backgroundColor: theme.border,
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
      color: theme.accent,
      fontWeight: '700',
    },
    moreItems: {
      ...typography.caption,
      color: theme.accent,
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
      borderColor: theme.border,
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
      color: theme.accent,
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
    guestPage: { flexGrow:1, alignItems:'center', justifyContent:'center', padding:16 },
    guestPanel: { width:'100%', maxWidth:530, padding:isMobile ? 20 : 36, paddingBottom:16, alignItems:'center',
      borderRadius:borderRadius.xl, backgroundColor:theme.surface, borderWidth:1, borderColor:theme.border },
    packageMark: { width:64, height:64, borderRadius:32, backgroundColor:theme.surfaceLight, alignItems:'center', justifyContent:'center' },
    guestTitle: { marginTop:18, fontFamily:displayFont, fontWeight:'700', color:theme.text, fontSize:isMobile ? 26 : 32, textAlign:'center' },
    guestHint: { marginTop:10, maxWidth:330, fontSize:16, lineHeight:24, color:theme.textSecondary, textAlign:'center' },
    guestActions: { marginTop:24, width:'100%', maxWidth:360, flexDirection:isMobile ? 'column' : 'row', gap:10 },
    guestButton: { flexGrow:1, minHeight:48, padding:10, borderRadius:borderRadius.md, justifyContent:'center', alignItems:'center' },
    browseLink: { minHeight:44, justifyContent:'center', marginTop:8 },
  });
