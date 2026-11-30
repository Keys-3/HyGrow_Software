import React, { useState, useCallback, useMemo } from 'react';
import { View, Text, StyleSheet, FlatList, TextInput, RefreshControl, Pressable, ScrollView, Platform, useWindowDimensions } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Search, AlertCircle, RefreshCw, ClipboardList, PackageOpen, X } from 'lucide-react-native';
import { useThemeColors, spacing, borderRadius, typography, buttonLabelAlignment } from '../../../src/theme/theme';
import MarketListingCard from '../../../src/components/MarketListingCard';
import SkeletonLoader from '../../../src/components/SkeletonLoader';
import { PressableScale } from '../../../src/components/PressableScale';
import useInventory from '../../../src/hooks/useInventory';
import useAdminUsers from '../../../src/hooks/useAdminUsers';
import useAppStore from '../../../src/store/useAppStore';
import { deleteDoc, doc } from 'firebase/firestore';
import { db } from '../../../firebase';
import { SagePageHero } from '../../../src/components/SagePageHero';
import { SageFeatureCards } from '../../../src/components/SageFeatureCards';
import { useNavigationTransition } from '../../../src/components/transitions/ScreenTransitionProvider';
import { canOpenMarketInventory, canOpenMarketOrders } from '../../../src/utils/appNavigation';
import { usesCoolifyAccounts } from '../../../src/services/coolifyAccount';

export default function MarketScreen() {
  const router = useRouter();
  const navigateWithTransition = useNavigationTransition();
  const { width: viewportWidth } = useWindowDimensions();
  const isMobile = viewportWidth < 768;
  const marketColumns = viewportWidth >= 1000 ? 2 : 1;
  const themeColors = useThemeColors();
  const styles = useMemo(() => createStyles(themeColors, isMobile), [themeColors, isMobile]);
  const { listings, loading, error, subscribeToMarketListings, fetchMarketListings } = useInventory();
  const { users: adminUsers } = useAdminUsers();
  const user = useAppStore((state) => state.user);
  const isAuthenticated = useAppStore((state) => state.isAuthenticated);
  const canBrowse = isAuthenticated || usesCoolifyAccounts;
  const farmerFeatures = useAppStore((state) => state.farmerFeatures);
  const showInventory = isAuthenticated && canOpenMarketInventory(user?.role, farmerFeatures);
  const showOrders = isAuthenticated && canOpenMarketOrders(user?.role);
  const [search, setSearch] = useState('');
  const [activeCategory, setActiveCategory] = useState('All');
  const adminSelectedFarmerId = useAppStore((state) => state.adminSelectedFarmerId);
  const [refreshing, setRefreshing] = useState(false);

  useFocusEffect(useCallback(() => {
    if (!canBrowse) return;
    const unsubscribe = subscribeToMarketListings();
    return () => {
      if (typeof unsubscribe === 'function') unsubscribe();
    };
  }, [canBrowse, subscribeToMarketListings]));

  const onRefresh = useCallback(async () => {
    if (!canBrowse) return;
    setRefreshing(true);
    try {
      await fetchMarketListings();
    } finally {
      setRefreshing(false);
    }
  }, [fetchMarketListings, canBrowse]);

  const availableListings = canBrowse ? listings : [];
  const firstLoad = canBrowse && loading && availableListings.length === 0;
  const searchTerm = search.trim().toLowerCase();
  const filtersApplied = Boolean(searchTerm || activeCategory !== 'All');
  const filteredListings = availableListings.filter((l) => {
    const matchesSearch = (l.title || '').toLowerCase().includes(searchTerm) ||
                          (l.category || '').toLowerCase().includes(searchTerm) ||
                          (l.farmer_name || '').toLowerCase().includes(searchTerm);
    const matchesCategory = activeCategory === 'All' || (l.category || '').toLowerCase() === activeCategory.toLowerCase();
    const matchesFarmer = user?.role === 'admin' && adminSelectedFarmerId ? l.farmer_id === adminSelectedFarmerId : true;
    return matchesSearch && matchesCategory && matchesFarmer;
  });

  const farmersList = adminUsers.filter(u => u.role === 'farmer' || u.role === 'admin');

  const navigateToDetail = (id) => {
    if (!canBrowse) {
      navigateWithTransition('/login', 'Sign In', 'section');
      return;
    }
    router.push(`/(tabs)/market/${id}`);
  };

  return (
    <View style={styles.container}>
      <FlatList
        keyboardShouldPersistTaps="handled"
        key={`market-columns-${marketColumns}`}
        numColumns={marketColumns}
        columnWrapperStyle={marketColumns > 1 ? styles.listRow : undefined}
        style={styles.list}
        ListHeaderComponent={(
          <View style={styles.webListHeader}>
            <SagePageHero
              eyebrow="HYGROW"
              title="Produce market"
              subtitle="Find available produce from growers."
              actionLabel={canBrowse ? 'Refresh listings' : undefined}
              actionIcon={<RefreshCw color="#0E4F3B" size={21} />}
              onAction={onRefresh}
              scene="market"
              sceneData={availableListings.length ? {
                priceLabel: `${availableListings[0].currency || '₹'}${availableListings[0].price}/${availableListings[0].unit || 'kg'}`,
              } : undefined}
              tickerItems={availableListings.slice(0, 4).map((listing) => listing.title)}
              chips={availableListings.length ? [`${availableListings.length} active listings`] : []}
              actions={!isAuthenticated ? (
                <View style={styles.authActions}>
                  <PressableScale
                    style={[styles.authBtn, { marginRight: spacing.sm, backgroundColor: 'transparent', borderWidth: 0 }]}
                    onPress={() => navigateWithTransition('/home', 'Home', 'section')}
                    activeScale={0.96}
                  >
                    <Text style={styles.authBtnText}>Home</Text>
                  </PressableScale>
                  <PressableScale
                    style={styles.authBtn}
                    onPress={() => navigateWithTransition('/login', 'Sign In', 'section')}
                    activeScale={0.96}
                  >
                    <Text style={styles.authBtnText}>Sign In</Text>
                  </PressableScale>
                </View>
              ) : null}
            />

            {(showInventory || showOrders) && <View style={styles.marketTools}>
              {showInventory && <PressableScale accessibilityRole="button" style={styles.marketTool}
                onPress={() => navigateWithTransition('/inventory', 'Inventory', 'section')}>
                <ClipboardList size={17} color={themeColors.primary} />
                <Text style={styles.authBtnText}>Inventory</Text>
              </PressableScale>}
              {showOrders && <PressableScale accessibilityRole="button" style={styles.marketTool}
                onPress={() => navigateWithTransition('/orders', 'Orders', 'section')}>
                <PackageOpen size={17} color={themeColors.primary} />
                <Text style={styles.authBtnText}>Orders</Text>
              </PressableScale>}
            </View>}

            {isAuthenticated && <SageFeatureCards variant="market" cards={[
              { tag: 'Fresh produce', title: 'Browse harvests', description: 'Find seasonal hydroponic produce from nearby growers.', graphic: 'market', onPress: () => setActiveCategory('All') },
              { tag: 'Vegetables', title: 'Browse vegetables', description: 'Filter the market to available vegetables.', graphic: 'inventory', onPress: () => setActiveCategory('Vegetables') },
            ]} />}

            {canBrowse && <View style={styles.searchContainer}>
              <Search size={18} color={themeColors.textMuted} style={styles.searchIcon} />
              <TextInput
                style={styles.searchInput}
                placeholder="Search listings"
                accessibilityLabel="Search listings"
                placeholderTextColor={themeColors.textMuted}
                value={search}
                onChangeText={setSearch}
              />
              {search.length > 0 && (
                <PressableScale accessibilityRole="button" accessibilityLabel="Clear search"
                  style={styles.clearSearch} onPress={() => setSearch('')}>
                  <X size={16} color={themeColors.textMuted} />
                </PressableScale>
              )}
            </View>}

            {canBrowse && <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.categoriesRow} contentContainerStyle={styles.categoriesContent}>
              {['All', 'Vegetables', 'Fruits', 'Herbs', 'Microgreens'].map((cat) => {
                const isActive = activeCategory === cat;
                return (
                  <PressableScale
                    key={cat}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isActive }}
                    onPress={() => setActiveCategory(cat)}
                    style={[
                      styles.categoryPill,
                      isActive && styles.categoryPillActive,
                    ]}
                    activeScale={0.96}
                  >
                    <Text style={[styles.categoryPillText, isActive && styles.categoryPillTextActive]}>{cat}</Text>
                  </PressableScale>
                );
              })}
            </ScrollView>}

            {firstLoad ? (
              <View style={styles.loadingContainer} accessibilityState={{ busy: true }}>
                <SkeletonLoader height={155} radius={borderRadius.lg} />
                <Text style={styles.loadingText} accessibilityLiveRegion="polite">Loading listings…</Text>
              </View>
            ) : canBrowse && error ? (
              <View style={styles.errorContainer}>
                <AlertCircle size={44} color={themeColors.danger} style={{ marginBottom: 12 }} />
                <Text accessibilityRole="alert" style={styles.errorText}>{error}</Text>
                <PressableScale accessibilityRole="button" disabled={refreshing}
                  style={styles.retryBtn} onPress={onRefresh} activeScale={0.96}>
                  <Text style={styles.retryBtnText}>Try again</Text>
                </PressableScale>
              </View>
            ) : null}
          </View>
        )}
        data={filteredListings}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => (
            <View style={[styles.listingCell, marketColumns > 1 && styles.listingCellColumn]}>
              <MarketListingCard
                listing={{
                  id: item.id,
                  title: item.title,
                  description: item.description,
                  price: item.price,
                  currency: item.currency,
                  unit: item.unit,
                  category: item.category,
                  stock: item.stock,
                  image_url: item.image_url,
                  imageUrl: item.image_url,
                  createdAt: item.created_at,
                  seller: {
                    name: item.farmer_name || 'Unknown Farm',
                    location: item.farmer_location,
                  },
                }}
                onPress={() => navigateToDetail(item.id)}
              />
            </View>
          )}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshControl={canBrowse ? (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={themeColors.primary}
              colors={[themeColors.primary]}
            />
          ) : undefined}
          ListEmptyComponent={
            !firstLoad && (!error || !canBrowse) ? (
              <View style={styles.emptyContainer}>
                <Text style={styles.emptyTitle}>{canBrowse
                  ? filtersApplied ? 'No matching listings' : 'No listings available'
                  : 'Sign in to see available produce'}</Text>
                {canBrowse && filtersApplied && <PressableScale accessibilityRole="button"
                  style={styles.retryBtn} onPress={() => { setSearch(''); setActiveCategory('All'); }}>
                  <Text style={styles.retryBtnText}>Clear filters</Text>
                </PressableScale>}
              </View>
            ) : null
          }
        />
    </View>
  );
}

const createStyles = (colors, isMobile = false) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  list: {
    flex: 1,
  },
  header: {
    padding: isMobile ? 16 : spacing.lg,
    paddingTop: isMobile ? 16 : spacing.lg,
    paddingBottom: spacing.sm,
  },
  headerTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  headerTextContainer: {
    flex: 1,
    paddingRight: spacing.sm,
  },
  authActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  marketTools: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  marketTool: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: borderRadius.md,
  },
  authBtn: {
    backgroundColor: colors.primary + '15',
    paddingHorizontal: spacing.lg,
    paddingVertical: 10,
    borderRadius: borderRadius.full,
    borderWidth: 1,
    borderColor: colors.primary + '50',
    flexDirection: 'row',
    alignItems: 'center',
  },
  authBtnText: {
    ...buttonLabelAlignment,
    ...typography.bodySmall,
    fontWeight: '700',
    color: colors.primary,
    letterSpacing: 0.5,
  },
  headerBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.adapt('rgba(16, 185, 129, 0.12)', colors.primaryGlow),
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 9999,
    borderWidth: 1,
    borderColor: colors.adapt('rgba(16, 185, 129, 0.25)', colors.border),
    alignSelf: 'flex-start',
    marginBottom: 8,
  },
  headerBadgeText: {
    color: colors.adapt('#34D399', colors.primaryLight),
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  title: {
    fontSize: 28,
    fontWeight: '800',
    color: colors.adapt('#F8FAF8', colors.text),
    letterSpacing: -0.8,
  },
  subtitle: {
    fontSize: 15,
    color: colors.adapt('#9CB0A2', colors.textSecondary),
    marginTop: 4,
    lineHeight: 20,
  },
  heroBanner: {
    marginHorizontal: spacing.lg,
    marginBottom: spacing.lg,
    height: 140,
    borderRadius: borderRadius.lg,
    overflow: 'hidden',
    position: 'relative',
    borderWidth: 1,
    borderColor: colors.adapt('rgba(52, 211, 153, 0.25)', colors.border),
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
    backgroundColor: colors.adapt('rgba(16, 185, 129, 0.2)', colors.primaryGlow),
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
    color: '#E8F3E6',
    letterSpacing: 0.6,
  },
  heroBannerTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: -0.3,
  },
  heroBannerSub: {
    fontSize: 13,
    color: 'rgba(255, 255, 255, 0.86)',
    marginTop: 2,
    fontWeight: '500',
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.adapt('#191C1E', colors.surface),
    marginHorizontal: isMobile ? 16 : spacing.lg,
    marginBottom: isMobile ? 12 : spacing.lg,
    borderRadius: 14,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderColor: colors.adapt('rgba(52, 211, 153, 0.22)', colors.border),
    ...Platform.select({
      web: {
        boxShadow: '0 4px 16px rgba(0, 0, 0, 0.25)',
      },
    }),
  },
  searchIcon: {
    marginRight: spacing.sm,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    paddingVertical: spacing.md,
    color: colors.text,
    fontSize: 18,
  },
  clearSearch: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  categoriesRow: {
    marginBottom: spacing.md,
    minHeight: 50,
    flexGrow: 0,
  },
  categoriesContent: {
    paddingHorizontal: isMobile ? 16 : spacing.lg,
    paddingVertical: spacing.sm,
    flexDirection: 'row',
  },
  categoryPill: {
    minHeight: 44,
    justifyContent: 'center',
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: borderRadius.full,
    borderWidth: 1,
    borderColor: colors.border,
    marginRight: spacing.sm,
    flexShrink: 0,
  },
  categoryPillActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  categoryPillPressed: {
    opacity: 0.8,
  },
  categoryPillText: {
    ...typography.bodySmall,
    color: colors.textSecondary,
    fontWeight: '500',
  },
  categoryPillTextActive: {
    color: colors.background,
    fontWeight: '700',
  },
  loadingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
  },
  loadingText: {
    ...typography.body,
    color: colors.textSecondary,
    marginTop: spacing.md,
  },
  errorContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
  },
  errorEmoji: {
    fontSize: 64,
    marginBottom: spacing.md,
  },
  errorText: {
    ...typography.body,
    color: colors.textSecondary,
    textAlign: 'center',
    marginBottom: spacing.lg,
  },
  retryBtn: {
    minHeight: 44,
    justifyContent: 'center',
    backgroundColor: colors.action,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: borderRadius.md,
  },
  retryBtnText: {
    ...buttonLabelAlignment,
    ...typography.body,
    fontWeight: '600',
    color: colors.actionText,
  },
  listContent: {
    paddingHorizontal: isMobile ? 16 : spacing.lg,
    paddingTop: isMobile ? 16 : spacing.lg,
    paddingBottom: isMobile ? 60 : 40,
    width: '100%',
    maxWidth: 1200,
    alignSelf: 'center',
  },
  webListHeader: {
    width: '100%',
  },
  listingCell: {
    width: '100%',
    alignItems: 'center',
    paddingHorizontal: isMobile ? 0 : spacing.xs,
  },
  listRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  listingCellColumn: {
    width: '50%',
    alignItems: 'stretch',
    paddingHorizontal: spacing.sm,
  },
  emptyContainer: {
    alignItems: 'center',
    padding: spacing.xxl,
    gap: spacing.sm,
  },
  emptyEmoji: {
    fontSize: 64,
    marginBottom: spacing.lg,
  },
  emptyTitle: {
    ...typography.h2,
    marginBottom: spacing.sm,
    color: colors.text,
  },
});
