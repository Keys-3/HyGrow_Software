import SafeImage from '../../../src/components/SafeImage';
import { useState, useEffect, useRef } from 'react';
import { useWindowDimensions, View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator, Modal, TextInput, KeyboardAvoidingView, Platform } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeft, PackageOpen } from 'lucide-react-native';
import { randomUUID } from 'expo-crypto';

import { useThemeColors, spacing, borderRadius, typography, buttonLabelAlignment } from '../../../src/theme/theme';
import { formatDate } from '../../../src/utils/helpers';
import { getProduceImageSource } from '../../../src/utils/produceImages';
import useAppStore from '../../../src/store/useAppStore';
import CustomAlert from '../../../src/components/CustomAlert';
import { useNavigationTransition } from '../../../src/components/transitions/ScreenTransitionProvider';
import { requestCoolifyMarketplace } from '../../../src/services/coolifyMarketplace';
import { MarketCartBar, useMarketCart } from '../../../src/components/MarketCart';

export default function ListingDetailScreen() {
  const { listingId, checkout } = useLocalSearchParams();
  const router = useRouter();
  const goBack = () => router.canGoBack() ? router.back() : router.replace('/market');
  const navigateWithTransition = useNavigationTransition();
  const themeColors = useThemeColors();
  const { width } = useWindowDimensions();
  const styles = createStyles(themeColors, width);
  const [listing, setListing] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const user = useAppStore((state) => state.user);

  const cart = useMarketCart();
  const inCart = cart.items.some(item => item.id === listingId);

  const [isBuyModalVisible, setIsBuyModalVisible] = useState(false);

  const [buyQuantity, setBuyQuantity] = useState(1);
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [stateVal, setStateVal] = useState('');
  const [pincode, setPincode] = useState('');
  const [placingOrder, setPlacingOrder] = useState(false);
  const checkoutKey = useRef(null);
  const openedCartCheckout = useRef(false);
  const [customAlert, setCustomAlert] = useState({ visible: false, title: '', message: '', buttons: [] });

  useEffect(() => {
    if (user) {
      setAddress(user.address || '');
      setCity(user.city || '');
      setStateVal(user.state || '');
      setPincode(user.pincode || '');
    }
  }, [user, isBuyModalVisible]);

  // Subscribe to listing changes in real-time
  useEffect(() => {
    if (!listingId) return;

    setLoading(true);

    const request = new AbortController();
    void requestCoolifyMarketplace('/listings/' + String(listingId), { signal: request.signal }).then(({ listing: data }) => {
      if (request.signal.aborted) return;
      if (!data) { setError('This listing is no longer available.'); return; }
      setError(null);
      setListing({ ...data, currency: '₹', createdAt: data.created_at, seller: { name: data.farmer_name } });
    }).catch(error => {
      if (!request.signal.aborted) setError(error.message);
    }).finally(() => {
      if (!request.signal.aborted) setLoading(false);
    });
    return () => request.abort();
  }, [listingId]);

  useEffect(() => {
    if (checkout !== 'cart' || openedCartCheckout.current || loading || error || !inCart ||
        !user || listing?.id !== listingId || listing.farmer_id === user.id || !(listing.stock > 0) ||
        (user.role !== 'customer')) return;
    openedCartCheckout.current = true;
    setIsBuyModalVisible(true);
  }, [checkout, loading, error, inCart, user, listing, listingId]);

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={themeColors.accent} />
        <Text style={styles.loadingText}>Loading listing...</Text>
      </View>
    );
  }

  if (error || !listing) {
    return (
      <View style={styles.errorContainer}>
        <PackageOpen size={44} color={themeColors.accent} style={{ marginBottom: spacing.md }} />
        <Text style={styles.errorText}>{error || 'Listing not found'}</Text>
        <Pressable style={styles.errorBackBtn} onPress={goBack}>
          <Text style={styles.errorBackBtnText}>Go Back</Text>
        </Pressable>
      </View>
    );
  }

  const handleInitiateOrder = async () => {
    if (!address.trim() || !city.trim() || !stateVal.trim() || !pincode.trim()) {
      setCustomAlert({
        visible: true,
        title: 'Error',
        message: 'Please fill in all shipping details.',
        buttons: [{ text: 'OK', onPress: () => setCustomAlert(prev => ({ ...prev, visible: false })) }]
      });
      return;
    }

    await handlePlaceOrder();
  };

  const handlePlaceOrder = async () => {
    if (!user?.id || useAppStore.getState().user?.id !== user.id) return;
    try {
      setPlacingOrder(true);

      checkoutKey.current ??= randomUUID();
      await requestCoolifyMarketplace('/orders', { method: 'POST', authenticated: true, body: {
        listing_id: listing.id, quantity: buyQuantity, idempotency_key: checkoutKey.current, expected_unit_price: listing.price,
        shipping_address: address.trim(), shipping_city: city.trim(),
        shipping_state: stateVal.trim(), shipping_pincode: pincode.trim(),
      } });

      if (useAppStore.getState().user?.id !== user.id) return;
      cart.remove(listing.id);
      setCustomAlert({
        visible: true,
        title: 'Success',
        message: 'Your order has been placed successfully!',
        buttons: [{
          text: 'OK',
          onPress: () => {
            setCustomAlert(prev => ({ ...prev, visible: false }));
            setIsBuyModalVisible(false);
            navigateWithTransition('/(tabs)/orders', 'Orders', 'tab');
          }
        }]
      });
    } catch (err) {
      console.error('Order creation failed:', err);
      setCustomAlert({
        visible: true,
        title: 'Error',
        message: err.message || 'Failed to place order. Please try again.',
        buttons: [{ text: 'OK', onPress: () => setCustomAlert(prev => ({ ...prev, visible: false })) }]
      });
    } finally {
      setPlacingOrder(false);
    }
  };

  const imageSource = getProduceImageSource(listing.title, listing.category, listing.image_url);

  return (
    <View style={styles.container}>
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Pressable onPress={goBack} style={styles.backBtn}>
        <ArrowLeft size={16} color={themeColors.accent} />
        <Text style={styles.backText}>Marketplace</Text>
      </Pressable>

      <SafeImage source={imageSource} style={styles.image} resizeMode="cover" />

      <View style={styles.header}>
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{listing.category}</Text>
        </View>
        <Text style={styles.title}>{listing.title}</Text>
        <Text style={styles.price}>
          {listing.currency}
          {listing.price} <Text style={styles.unit}>{listing.unit}</Text>
        </Text>
      </View>

      <View style={styles.sellerCard}>
        <View style={styles.sellerHeader}>
          <View style={styles.avatarPlaceholder}>
            <Text style={styles.avatarText}>
              {listing.seller.name.charAt(0)}
            </Text>
          </View>
          <View style={styles.sellerInfo}>
            <Text style={styles.sellerName}>{listing.seller.name}</Text>
            {!!listing.seller.location && <Text style={styles.sellerLocation}>
              📍 {listing.seller.location}
            </Text>}
          </View>
          <View style={styles.ratingBadge}>
          </View>
        </View>
      </View>

      <View style={styles.detailsSection}>
        <Text style={styles.sectionTitle}>Description</Text>
        <Text style={styles.description}>
          {listing.description || 'No description available.'}
        </Text>

        <View style={styles.metaRow}>
          <Text style={styles.metaLabel}>Available Stock:</Text>
          <Text style={styles.metaValue}>
            {listing.stock} {listing.unit.replace(/^per\s+/i, '')}
          </Text>
        </View>
        <View style={styles.metaRow}>
          <Text style={styles.metaLabel}>Listed On:</Text>
          <Text style={styles.metaValue}>
            {formatDate(listing.createdAt)}
          </Text>
        </View>
      </View>

      {/* Button Row / Actions */}
      {listing.farmer_id && user?.id && listing.farmer_id === user.id ? (
        <View style={styles.buttonRow}>
          <Pressable
            style={[styles.contactBtn, { backgroundColor: themeColors.card, borderColor: themeColors.border, borderWidth: 1 }]}
            onPress={() => navigateWithTransition('/(tabs)/inventory', 'Inventory', 'tab')}
          >
            <Text style={[styles.contactBtnText, { color: themeColors.text }]}>Manage Your Listing</Text>
          </Pressable>
        </View>
      ) : (!user || user.role === 'customer') && (
        <View style={styles.buttonRow}>

          <Pressable
            style={({ pressed }) => [
              listing.stock > 0 ? styles.buyBtn : styles.disabledBtn,
              pressed && styles.pressed,
            ]}
            onPress={() => {
              if (!user) {
                setCustomAlert({
                  visible: true,
                  title: 'Sign In Required',
                  message: 'Please sign in or create an account to place an order.',
                  buttons: [
                    { text: 'Cancel', onPress: () => setCustomAlert(prev => ({ ...prev, visible: false })) },
                    { 
                      text: 'Sign In', 
                      onPress: () => {
                        setCustomAlert(prev => ({ ...prev, visible: false }));
                        navigateWithTransition('/login', 'Sign In', 'section');
                      }
                    }
                  ]
                });
                return;
              }
              if (listing.stock > 0) {
                checkoutKey.current = null;
                setIsBuyModalVisible(true);

              }
            }}
            disabled={listing.stock <= 0}
          >
            <Text style={styles.buyBtnText}>
              {listing.stock > 0 ? 'Buy Now' : 'Out of Stock'}
            </Text>
          </Pressable>
        </View>
      )}

      {user && listing.farmer_id !== user.id && (user.role === 'customer') && listing.stock > 0 && (
        <Pressable accessibilityRole="button" style={styles.addToCart}
          onPress={() => inCart
            ? router.push('/market/cart')
            : cart.add({ id: listing.id, title: listing.title })}>
          <Text style={styles.contactBtnHalfText}>{inCart ? 'In cart' : 'Add to cart'}</Text>
        </Pressable>
      )}

      {/* Checkout Modal */}
      <Modal
        visible={isBuyModalVisible}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setIsBuyModalVisible(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalOverlay}
        >
          <ScrollView 
            style={styles.modalContainer}
            contentContainerStyle={styles.modalContent}
            keyboardShouldPersistTaps="handled"
          >
            <Text style={styles.modalTitle}>Checkout produce</Text>

            <View style={styles.modalItemDetails}>
              <Text style={styles.modalItemTitle}>{listing.title}</Text>
              <Text style={styles.modalItemSub}>Price: {listing.currency}{listing.price} {listing.unit}</Text>
              <Text style={styles.modalItemSub}>Available Stock: {listing.stock} {listing.unit.replace(/^per\s+/i, '')}</Text>
            </View>

            {/* Quantity Selector */}
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Select Quantity</Text>
              <View style={styles.qtyContainer}>
                <Pressable 
                  style={styles.qtyBtn} 
                  onPress={() => setBuyQuantity(q => Math.max(1, q - 1))}
                >
                  <Text style={styles.qtyBtnText}>-</Text>
                </Pressable>
                <Text style={styles.qtyText}>{buyQuantity}</Text>
                <Pressable 
                  style={styles.qtyBtn} 
                  onPress={() => setBuyQuantity(q => Math.min(listing.stock, q + 1))}
                >
                  <Text style={styles.qtyBtnText}>+</Text>
                </Pressable>
              </View>
            </View>

            {/* Shipping details */}
            <Text style={styles.modalSectionTitle}>Shipping Information</Text>

            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Address *</Text>
              <TextInput
                style={styles.textInput}
                placeholder="Street address, apartment, sector..."
                placeholderTextColor={themeColors.textMuted}
                value={address}
                onChangeText={setAddress}
                accessibilityLabel="Shipping address"
                autoComplete="street-address"
                maxLength={500}
              />
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>City *</Text>
              <TextInput
                style={styles.textInput}
                placeholder="e.g. New Delhi"
                placeholderTextColor={themeColors.textMuted}
                value={city}
                onChangeText={setCity}
                accessibilityLabel="Shipping city"
                autoComplete="address-level2"
                maxLength={100}
              />
            </View>

            <View style={styles.row}>
              <View style={[styles.inputGroup, styles.formField]}>
                <Text style={styles.inputLabel}>State *</Text>
                <TextInput
                  style={styles.textInput}
                  placeholder="e.g. Delhi"
                  placeholderTextColor={themeColors.textMuted}
                  value={stateVal}
                  onChangeText={setStateVal}
                  accessibilityLabel="Shipping state"
                  autoComplete="address-level1"
                  maxLength={100}
                />
              </View>
              <View style={[styles.inputGroup, styles.formField]}>
                <Text style={styles.inputLabel}>Pincode *</Text>
                <TextInput
                  style={styles.textInput}
                  placeholder="e.g. 110001"
                  placeholderTextColor={themeColors.textMuted}
                  value={pincode}
                  onChangeText={setPincode}
                  accessibilityLabel="Shipping postal code"
                  autoComplete="postal-code"
                  maxLength={20}
                />
              </View>
            </View>

            {/* Payment Method */}
            <Text style={styles.modalSectionTitle}>Payment Method</Text>

            <View style={styles.paymentMethodContainer}>
              <View
                style={[styles.paymentOption, styles.paymentOptionActive]}
              >
                <Text style={styles.paymentOptionEmoji}>💵</Text>
                <Text style={[styles.paymentOptionText, styles.paymentOptionTextActive]}>Cash on Delivery</Text>
              </View>

            </View>

            {/* Order Summary */}
            <View style={styles.summaryContainer}>
              <Text style={styles.summaryTitle}>Order Summary</Text>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Items total:</Text>
                <Text style={styles.summaryValue}>{listing.currency}{(listing.price * buyQuantity).toFixed(2)}</Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Delivery charges:</Text>
                <Text style={[styles.summaryValue, { color: themeColors.success }]}>FREE</Text>
              </View>
              <View style={styles.divider} />
              <View style={styles.summaryRow}>
                <Text style={styles.summaryTotalLabel}>Order Total:</Text>
                <Text style={styles.summaryTotalValue}>{listing.currency}{(listing.price * buyQuantity).toFixed(2)}</Text>
              </View>
            </View>

            {/* Action Buttons */}
            <View style={styles.modalActions}>
              <Pressable 
                style={({ pressed }) => [styles.modalCancelBtn, pressed && styles.pressed]}
                onPress={() => setIsBuyModalVisible(false)}
                disabled={placingOrder}
              >
                <Text style={styles.modalCancelBtnText}>Cancel</Text>
              </Pressable>

              <Pressable 
                style={({ pressed }) => [styles.modalConfirmBtn, pressed && styles.pressed]}
                onPress={handleInitiateOrder}
                disabled={placingOrder}
              >
                {placingOrder ? (
                  <ActivityIndicator color={themeColors.background} size="small" />
                ) : (
                  <Text style={styles.modalConfirmBtnText}>Place Order</Text>
                )}
              </Pressable>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>

      <CustomAlert 
        visible={customAlert.visible}
        title={customAlert.title}
        message={customAlert.message}
        buttons={customAlert.buttons}
        onDismiss={() => setCustomAlert(prev => ({ ...prev, visible: false }))}
      />

      <View style={{ height: cart.items.length > 0 ? 90 : 40 }} />
    </ScrollView>
    <MarketCartBar />
    </View>
  );
}

const createStyles = (colors, width = 1024) => StyleSheet.create({
  loadingContainer: {
    flex: 1,
    backgroundColor: colors.background,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    ...typography.body,
    color: colors.textSecondary,
    marginTop: spacing.md,
  },
  errorContainer: {
    flex: 1,
    backgroundColor: colors.background,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.xl,
  },
  errorText: {
    ...typography.body,
    color: colors.textSecondary,
    textAlign: 'center',
    marginBottom: spacing.lg,
  },
  errorBackBtn: {
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: borderRadius.md,
  },
  errorBackBtnText: {
    ...buttonLabelAlignment,
    ...typography.body,
    fontWeight: '600',
    color: colors.background,
  },
  container: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  content: {
    padding: spacing.lg,
    paddingTop: 60,
    width: '100%',
    maxWidth: 1120,
    alignSelf: 'center',
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: spacing.md,
    alignSelf: 'flex-start',
  },
  backText: {
    color: colors.accent,
    ...typography.body,
    fontWeight: '600',
  },
  image: {
    height: 250,
    width: '100%',
    borderRadius: borderRadius.lg,
    marginBottom: spacing.lg,
  },
  header: {
    marginBottom: spacing.lg,
  },
  badge: {
    backgroundColor: colors.surfaceLight,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: borderRadius.full,
    alignSelf: 'flex-start',
    marginBottom: spacing.sm,
  },
  badgeText: {
    ...typography.caption,
    color: colors.accent,
    fontWeight: '600',
    textTransform: 'uppercase',
  },
  title: {
    ...typography.h1,
    marginBottom: spacing.xs,
    color: colors.text,
  },
  price: {
    ...typography.h2,
    color: colors.accent,
  },
  unit: {
    ...typography.body,
    color: colors.textSecondary,
  },
  sellerCard: {
    backgroundColor: colors.surface,
    padding: spacing.md,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.lg,
  },
  sellerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatarPlaceholder: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.primary + '20',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: spacing.md,
  },
  avatarText: {
    fontSize: 20,
    fontWeight: 'bold',
    color: colors.accent,
  },
  sellerInfo: {
    flex: 1,
  },
  sellerName: {
    ...typography.body,
    fontWeight: '600',
    marginBottom: 2,
    color: colors.text,
  },
  sellerLocation: {
    ...typography.caption,
    color: colors.textSecondary,
  },
  ratingBadge: {
    backgroundColor: colors.surfaceLight,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: borderRadius.sm,
  },
  ratingText: {
    ...typography.caption,
    fontWeight: '600',
  },
  detailsSection: {
    marginBottom: spacing.xl,
  },
  sectionTitle: {
    ...typography.h2,
    marginBottom: spacing.md,
    color: colors.text,
  },
  description: {
    ...typography.body,
    color: colors.textSecondary,
    lineHeight: 24,
    marginBottom: spacing.lg,
  },
  metaRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    justifyContent: 'space-between',
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  metaLabel: {
    ...typography.body,
    color: colors.textSecondary,
    flexShrink: 1,
  },
  metaValue: {
    ...typography.body,
    fontWeight: '600',
    color: colors.text,
  },
  contactBtn: {
    backgroundColor: colors.action,
    padding: spacing.md,
    borderRadius: borderRadius.md,
    alignItems: 'center',
  },
  pressed: {
    opacity: 0.8,
  },
  contactBtnText: {
    ...buttonLabelAlignment,
    ...typography.body,
    fontWeight: '700',
    color: colors.actionText,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: spacing.md,
    marginTop: spacing.md,
  },
  addToCart: {
    minHeight: 44, marginTop: spacing.sm, alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: colors.primary, borderRadius: borderRadius.md,
  },
  contactBtnHalf: {
    flex: 1,
    backgroundColor: colors.surface,
    padding: spacing.md,
    borderRadius: borderRadius.md,
    alignItems: 'center',
    borderWidth: 2,
    borderColor: colors.primary,
  },
  contactBtnHalfText: {
    ...typography.body,
    fontWeight: '700',
    color: colors.accent,
  },
  buyBtn: {
    flex: 1,
    backgroundColor: colors.action,
    padding: spacing.md,
    borderRadius: borderRadius.md,
    alignItems: 'center',
  },
  buyBtnText: {
    ...buttonLabelAlignment,
    ...typography.body,
    fontWeight: '700',
    color: colors.actionText,
  },
  disabledBtn: {
    flex: 1,
    backgroundColor: colors.surfaceLight,
    padding: spacing.md,
    borderRadius: borderRadius.md,
    alignItems: 'center',
    opacity: 0.5,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: 'flex-end',
  },
  centerOverlay: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.lg,
  },
  modalContainer: {
    width: '100%',
    minWidth: 0,
    maxWidth: 640,
    alignSelf: 'center',
    backgroundColor: colors.background,
    borderTopLeftRadius: borderRadius.xl,
    borderTopRightRadius: borderRadius.xl,
    maxHeight: '90%',
  },
  modalContent: {
    padding: spacing.lg,
    paddingBottom: 24,
  },
  modalTitle: {
    ...typography.h2,
    marginBottom: spacing.sm,
    color: colors.text,
  },
  modalItemDetails: {
    backgroundColor: colors.surface,
    padding: spacing.md,
    borderRadius: borderRadius.md,
    marginBottom: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  modalItemTitle: {
    ...typography.h3,
    marginBottom: 4,
    color: colors.text,
  },
  modalItemSub: {
    ...typography.bodySmall,
    color: colors.textSecondary,
    marginTop: 2,
  },
  modalSectionTitle: {
    ...typography.h3,
    marginTop: spacing.md,
    marginBottom: spacing.sm,
    color: colors.text,
  },
  qtyContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: spacing.xs,
  },
  qtyBtn: {
    backgroundColor: colors.surfaceLight,
    width: 40,
    height: 40,
    borderRadius: borderRadius.sm,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  qtyBtnText: {
    fontSize: 20,
    fontWeight: 'bold',
    color: colors.text,
  },
  qtyText: {
    ...typography.h3,
    color: colors.text,
    marginHorizontal: spacing.lg,
  },
  inputGroup: {
    marginBottom: spacing.md,
  },
  inputLabel: {
    ...typography.label,
    marginBottom: spacing.xs,
    color: colors.text,
  },
  textInput: {
    minWidth: 0,
    width: '100%',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: borderRadius.md,
    padding: spacing.md,
    color: colors.text,
    fontSize: 18,
  },
  formField: { flexGrow: width < 600 ? 0 : 1, flexShrink: width < 600 ? 0 : 1, flexBasis: width < 600 ? 'auto' : 0, minWidth: 0, width: width < 600 ? '100%' : undefined },
  row: {
    gap: 12,
    flexDirection: width < 600 ? 'column' : 'row',
  },
  summaryContainer: {
    backgroundColor: colors.surface,
    padding: spacing.md,
    borderRadius: borderRadius.md,
    marginTop: spacing.md,
    marginBottom: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  paymentMethodContainer: {
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  paymentOption: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: spacing.md,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  paymentOptionActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primary + '10',
  },
  paymentOptionDisabled: {
    opacity: 0.5,
  },
  paymentOptionEmoji: {
    fontSize: 24,
    marginRight: spacing.md,
  },
  paymentOptionText: {
    ...typography.body,
    color: colors.text,
    fontWeight: '500',
  },
  paymentOptionTextActive: {
    color: colors.accent,
    fontWeight: '700',
  },
  upiInfoText: {
    ...typography.caption,
    color: colors.textSecondary,
    marginTop: 2,
  },
  summaryTitle: {
    ...typography.body,
    fontWeight: '700',
    marginBottom: spacing.sm,
    color: colors.text,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginVertical: 4,
  },
  summaryLabel: {
    ...typography.bodySmall,
    color: colors.textSecondary,
  },
  summaryValue: {
    ...typography.bodySmall,
    fontWeight: '600',
    color: colors.text,
  },
  summaryTotalLabel: {
    ...typography.body,
    fontWeight: '700',
    color: colors.text,
  },
  summaryTotalValue: {
    ...typography.h3,
    color: colors.accent,
  },
  modalActions: {
    flexDirection: 'row',
    gap: spacing.md,
    marginTop: spacing.md,
  },
  modalCancelBtn: {
    flex: 1,
    backgroundColor: colors.surfaceLight,
    padding: spacing.md,
    borderRadius: borderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  modalCancelBtnText: {
    ...buttonLabelAlignment,
    ...typography.body,
    fontWeight: '600',
    color: colors.text,
  },
  modalConfirmBtn: {
    flex: 1,
    backgroundColor: colors.action,
    padding: spacing.md,
    borderRadius: borderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalConfirmBtnText: {
    ...buttonLabelAlignment,
    ...typography.body,
    fontWeight: '600',
    color: colors.actionText,
  },
  utrModalContainer: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.xl,
    padding: spacing.xl,
    width: '100%',
    maxWidth: 400,
    borderWidth: 1,
    borderColor: colors.border,
  },
  utrInstructions: {
    ...typography.body,
    color: colors.textSecondary,
    marginBottom: spacing.lg,
    textAlign: 'center',
  },
});
