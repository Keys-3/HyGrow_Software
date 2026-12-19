import { CheckoutBill } from '../../../src/components/CheckoutBill';
import { PackageOpen } from 'lucide-react-native';
import SafeImage from '../../../src/components/SafeImage';
import { useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator, KeyboardAvoidingView, Modal, TextInput, Platform, useWindowDimensions } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import useCoolifyOrders, { coolifyOrderActions, type CoolifyOrder } from '../../../src/hooks/useCoolifyOrders';
import { useAccountWorkspace } from '../../../src/components/AccountWorkspace';
import useAppStore from '../../../src/store/useAppStore';
import { useThemeColors, spacing, borderRadius, typography, buttonLabelAlignment } from '../../../src/theme/theme';
import { formatDate, formatTime } from '../../../src/utils/helpers';
import { deliveryLocation } from '../../../src/utils/marketShop';
import { getProduceImageSource } from '../../../src/utils/produceImages';
import CustomAlert from '../../../src/components/CustomAlert';

type OrderStatus = 'pending' | 'confirmed' | 'processing' | 'out_for_delivery' | 'delivered' | 'cancelled' | 'returned';

const getStatusConfig = (colors: any): Record<OrderStatus, { color: string; label: string; description: string }> => ({
  pending: { color: colors.warning, label: 'Pending', description: 'Order placed, awaiting confirmation' },
  confirmed: { color: colors.info, label: 'Confirmed', description: 'Order confirmed by seller' },
  processing: { color: colors.accent, label: 'Processing', description: 'Order is being prepared' },
  out_for_delivery: { color: colors.info, label: 'Out for Delivery', description: 'Order is out for delivery' },
  delivered: { color: colors.success, label: 'Delivered', description: 'Order delivered successfully' },
  cancelled: { color: colors.danger, label: 'Cancelled', description: 'Order has been cancelled' },
  returned: { color: colors.warning, label: 'Returned', description: 'Item has been returned' },
});

const STATUS_FLOW: OrderStatus[] = ['pending', 'confirmed', 'processing', 'out_for_delivery', 'delivered'];

type DetailOrders = {
  orders: CoolifyOrder[];
  loading: boolean;
  error: string | null;
  fetchOrders: () => unknown;
  cancelOrder: (id: string) => Promise<unknown>;
  updateOrderStatus: (id: string, status: OrderStatus, notes?: string, location?: string) => Promise<unknown>;
};

export default function OrderDetailRoute() {
  const { orderId } = useLocalSearchParams();
  const id = typeof orderId === 'string' && orderId ? orderId : null;
  return <CoolifyOrderDetail key={id} orderId={id} />;
}

function CoolifyOrderDetail({ orderId }: { orderId: string | null }) {
  const ordersState = useCoolifyOrders(orderId);
  return <OrderDetailScreen orderId={orderId} ordersState={ordersState} />;
}

function OrderDetailScreen({ orderId, ordersState }: { orderId: string | null; ordersState: DetailOrders }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const goBack = () => router.canGoBack() ? router.back() : router.replace('/orders');
  const themeColors = useThemeColors();
  const { width, fontScale } = useWindowDimensions();
  const styles = createStyles(themeColors, width < 680 * Math.max(1, fontScale));
  const { orders, loading: ordersLoading, error: orderError, fetchOrders, cancelOrder, updateOrderStatus } = ordersState;
  const signedInUser = useAppStore((state) => state.user);
  const workspace = useAccountWorkspace();
  const user = workspace?.account ?? signedInUser;
  const [updating, setUpdating] = useState(false);
  const [customAlert, setCustomAlert] = useState({ visible: false, title: '', message: '', buttons: [] as any });

  // Tracking Modal State
  const [trackingModalVisible, setTrackingModalVisible] = useState(false);
  const [trackingLocation, setTrackingLocation] = useState('');
  const [trackingNotes, setTrackingNotes] = useState('');
  const [selectedStatus, setSelectedStatus] = useState<OrderStatus>('pending');

  const order = orders.find(o => o.id === orderId);

  if (ordersLoading && !order) {
    return (
      <View style={styles.container}>
        <ActivityIndicator size="large" color={themeColors.accent} style={{ marginTop: 100 }} />
      </View>
    );
  }

  if (!order) {
    return (
      <View style={styles.container}>
        <View style={styles.errorContainer}>
          <PackageOpen size={44} color={themeColors.accent} style={{ marginBottom: spacing.md }} />
          <Text accessibilityRole="alert" style={styles.errorTitle}>{orderError || 'Order not found'}</Text>
          {!orderError && <Text style={styles.errorSubtitle}>This order may have been removed or does not exist</Text>}
          {Boolean(orderId) && (
            <Pressable accessibilityRole="button" style={styles.errorBackBtn} onPress={() => void fetchOrders()}>
              <Text style={styles.errorBackBtnText}>Try again</Text>
            </Pressable>
          )}
          <Pressable accessibilityRole="button" style={styles.backLink} onPress={goBack}>
            <Text style={[styles.errorBackBtnText, { color: themeColors.accent }]}>Back to orders</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  const statusConfig = getStatusConfig(themeColors)[order.status as OrderStatus] || getStatusConfig(themeColors).pending;
  const currentStepIndex = STATUS_FLOW.indexOf(order.status as OrderStatus);
  const delegated = Boolean(workspace && signedInUser?.role === 'admin');
  const actions = coolifyOrderActions(order, user, delegated);
  const canCancel = actions.canCancel;
  const canUpdateStatus = Boolean(actions.nextStatus);

  const trackingStatuses = actions?.nextStatus ? [actions.nextStatus] : STATUS_FLOW;

  const handleCancel = () => {
    setCustomAlert({
      visible: true,
      title: 'Cancel Order',
      message: 'Are you sure you want to cancel this order? This action cannot be undone.',
      buttons: [
        { text: 'No, Keep Order', style: 'cancel', onPress: () => setCustomAlert((prev: any) => ({ ...prev, visible: false })) },
        {
          text: 'Yes, Cancel',
          style: 'destructive',
          onPress: async () => {
            setCustomAlert((prev: any) => ({ ...prev, visible: false }));
            try {
              setUpdating(true);
              await cancelOrder(order.id);
              setCustomAlert({
                visible: true,
                title: 'Success',
                message: 'Order has been cancelled',
                buttons: [{ text: 'OK', onPress: () => setCustomAlert((prev: any) => ({ ...prev, visible: false })) }]
              });
            } catch (err: any) {
              setCustomAlert({
                visible: true,
                title: 'Error',
                message: err.message,
                buttons: [{ text: 'OK', onPress: () => setCustomAlert((prev: any) => ({ ...prev, visible: false })) }]
              });
            } finally {
              setUpdating(false);
            }
          }
        }
      ]
    });
  };


  const openUpdateModal = () => {
    const nextStatus = actions?.nextStatus || STATUS_FLOW[currentStepIndex + 1] || STATUS_FLOW[STATUS_FLOW.length - 1];
    setSelectedStatus(nextStatus);
    setTrackingLocation('');
    setTrackingNotes('');
    setTrackingModalVisible(true);
  };

  const submitTrackingUpdate = async () => {
    try {
      setUpdating(true);
      setTrackingModalVisible(false);
      await updateOrderStatus(order.id, selectedStatus, trackingNotes, trackingLocation);
      setCustomAlert({
        visible: true,
        title: 'Success',
        message: `Order updated successfully`,
        buttons: [{ text: 'OK', onPress: () => setCustomAlert((prev: any) => ({ ...prev, visible: false })) }]
      });
    } catch (err: any) {
      setCustomAlert({
        visible: true,
        title: 'Error',
        message: err.message,
        buttons: [{ text: 'OK', onPress: () => setCustomAlert((prev: any) => ({ ...prev, visible: false })) }]
      });
    } finally {
      setUpdating(false);
    }
  };


  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={styles.content}>
        <Pressable accessibilityRole="button" onPress={goBack} style={styles.backBtn}>
          <Text style={styles.backText}>Back</Text>
        </Pressable>

        {/* Header */}
        <View style={styles.header}>
          <Text style={styles.title}>Order #{order.id.slice(0, 8).toUpperCase()}</Text>
          <Text style={styles.date}>{formatDate(order.created_at)} at {formatTime(order.created_at)}</Text>
        </View>

        {/* Status Progress */}
        <View style={styles.progressCard}>
          <Text style={styles.sectionTitle}>Order Status</Text>
          <View style={styles.statusRow}>
            <View style={[styles.currentStatusBadge, { backgroundColor: statusConfig.color + '20' }]}>
              <Text style={[styles.currentStatusText, { color: statusConfig.color }]}>{statusConfig.label}</Text>
            </View>
            <Text style={styles.statusDescription}>{statusConfig.description}</Text>
          </View>

          {/* Progress Steps */}
          {currentStepIndex >= 0 && <View style={styles.progressSteps}>
            {STATUS_FLOW.map((status, index) => {
              const config = getStatusConfig(themeColors)[status];
              const isCompleted = index <= currentStepIndex;
              const isCurrent = index === currentStepIndex;

              return (
                <View key={status} style={styles.stepContainer}>
                  <View style={[styles.stepDot, isCompleted && { backgroundColor: themeColors.action }]}>
                    {isCompleted ? (
                      <Text style={styles.stepCheck}>✓</Text>
                    ) : (
                      <View style={styles.stepDotEmpty} />
                    )}
                  </View>
                  <Text style={[styles.stepLabel, isCurrent && styles.stepLabelActive]}>{config.label}</Text>
                </View>
              );
            })}
          </View>}
        </View>

        {/* Items */}
        <View style={styles.itemsCard}>
          <Text style={styles.sectionTitle}>Items ({order.items?.length || 0})</Text>
          {order.items?.map((item: any, i: number) => {
            const itemImg = getProduceImageSource(item.product_name, item.category, item.image_url);
            return (
              <View key={i} style={styles.itemRow}>
                <SafeImage source={itemImg} style={styles.itemThumb} resizeMode="cover" />
                <View style={styles.itemInfo}>
                  <Text style={styles.itemName}>{item.product_name}</Text>
                  <Text style={styles.itemQty}>Quantity: {item.quantity} {item.unit?.replace('per ', '') || 'unit'}</Text>
                </View>
                <Text style={styles.itemPrice}>₹{item.total_price.toFixed(2)}</Text>
              </View>
            );
          })}
          <View style={styles.divider} />
          <CheckoutBill subtotal={order.items?.reduce((sum, item) => sum + item.total_price, 0) ?? order.total_amount}
            charges={order.charges} exempt={!!order.exempt_hsn} receiptTotal={order.total_amount} />
          <View style={styles.divider} />
          <View style={styles.paymentRow}>
            <Text style={styles.paymentLabel}>Payment Method</Text>
            <Text style={styles.paymentMethod}>
              {order.payment_method === 'Razorpay' ? 'Paid online · Razorpay' : 'Cash on delivery'}
            </Text>
          </View>
          {user?.role === 'farmer' && typeof order.grower_paise === 'number' && typeof order.platform_paise === 'number' && <>
            <View style={styles.divider} />
            <View style={styles.paymentRow}>
              <Text style={styles.paymentLabel}>Grower share · 80%</Text>
              <Text style={styles.paymentMethod}>₹{(order.grower_paise / 100).toFixed(2)}</Text>
            </View>
            <View style={styles.paymentRow}>
              <Text style={styles.paymentLabel}>HyGrow · 20%</Text>
              <Text style={styles.paymentMethod}>₹{(order.platform_paise / 100).toFixed(2)}</Text>
            </View>
            <Text style={styles.addressText}>
              {order.status === 'cancelled' || order.status === 'returned' ? 'Order closed. Contact HyGrow for settlement details.'
                : order.payment_method !== 'Razorpay' ? (order.reconciled_at ? 'Cash payment reconciled' : 'Cash on delivery · Manual settlement')
                : order.payout_status === 'processed' ? 'Transfer processed by Razorpay'
                : order.payout_status === 'failed' || order.payout_status === 'reversed' ? 'Transfer needs attention. Contact HyGrow.'
                : 'Transfer pending'}
            </Text>
          </>}
        </View>

        {/* Shipping Address */}
        {order.shipping_address && (
          <View style={styles.addressCard}>
            <Text style={styles.sectionTitle}>Shipping Address</Text>
            <Text style={styles.addressText}>{order.shipping_address}</Text>
            {order.shipping_city && (
              <Text style={styles.addressText}>{deliveryLocation(order.shipping_city, order.shipping_state, order.shipping_pincode)}</Text>
            )}
          </View>
        )}

        {/* Tracking History */}
        {order.tracking && order.tracking.length > 0 && (
          <View style={styles.trackingCard}>
            <Text style={styles.sectionTitle}>Tracking History</Text>
            {[...order.tracking].sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()).map((track: any, i: number) => {
              const trackConfig = getStatusConfig(themeColors)[track.status as OrderStatus] || getStatusConfig(themeColors).pending;
              return (
                <View key={i} style={styles.trackItem}>
                  <View style={[styles.trackDot, { backgroundColor: trackConfig.color }]} />
                  <View style={styles.trackContent}>
                    <Text style={styles.trackStatus}>{trackConfig.label}</Text>
                    {track.location && <Text style={styles.trackLocation}>📍 {track.location}</Text>}
                    {track.notes && <Text style={styles.trackNotes}>{track.notes}</Text>}
                    <Text style={styles.trackTime}>{formatDate(track.created_at)} {formatTime(track.created_at)}</Text>
                  </View>
                </View>
              );
            })}
          </View>
        )}

        {/* Actions */}
        {canCancel && (
          <Pressable accessibilityRole="button" style={[styles.actionBtn, styles.cancelBtn]} onPress={handleCancel} disabled={updating}>
            {updating ? <ActivityIndicator color={themeColors.danger} /> : (
              <Text style={styles.cancelBtnText}>Cancel Order</Text>
            )}
          </Pressable>
        )}

        {canUpdateStatus && (
          <Pressable accessibilityRole="button" style={[styles.actionBtn, styles.updateBtn]} onPress={openUpdateModal} disabled={updating}>
            {updating ? <ActivityIndicator color={themeColors.background} /> : (
              <Text style={styles.updateBtnText}>{delegated ? 'Update order status' : 'Update Tracking'}</Text>
            )}
          </Pressable>
        )}

        <View style={{ height: 40 }} />
      </ScrollView>

      {/* Manual Tracking Modal */}
      <Modal
        visible={trackingModalVisible}
        transparent
        statusBarTranslucent
        navigationBarTranslucent
        animationType="slide"
        onRequestClose={() => setTrackingModalVisible(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={[styles.modalOverlay, { paddingTop: insets.top + spacing.sm }]}
        >
          <ScrollView
            style={styles.modalContent}
            contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.lg + insets.bottom }}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            accessibilityViewIsModal
          >
            <Text style={styles.modalTitle}>{delegated ? 'Update order status' : 'Update Order Tracking'}</Text>

            <Text style={styles.inputLabel}>Status</Text>
            <View style={styles.statusChips}>
              {trackingStatuses.map(status => (
                <Pressable 
                  key={status}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: selectedStatus === status }}
                  style={[
                    styles.statusChip, 
                    selectedStatus === status && { backgroundColor: themeColors.primary, borderColor: themeColors.primary }
                  ]}
                  onPress={() => setSelectedStatus(status)}
                >
                  <Text style={[
                    styles.statusChipText,
                    selectedStatus === status && { color: themeColors.background }
                  ]}>{getStatusConfig(themeColors)[status].label}</Text>
                </Pressable>
              ))}
            </View>

            <Text style={styles.inputLabel}>Notes (Optional)</Text>
            <TextInput
              accessibilityLabel="Tracking notes"
              style={[styles.textInput, styles.textArea]}
              placeholder="e.g. Package is ready for dispatch"
              placeholderTextColor={themeColors.textSecondary}
              value={trackingNotes}
              onChangeText={setTrackingNotes}
              maxLength={2000}
              multiline
              numberOfLines={3}
            />

            <View style={styles.modalActions}>
              <Pressable accessibilityRole="button" style={styles.modalCancelBtn} onPress={() => setTrackingModalVisible(false)}>
                <Text style={styles.modalCancelBtnText}>Cancel</Text>
              </Pressable>
              <Pressable accessibilityRole="button" style={styles.modalSubmitBtn} onPress={submitTrackingUpdate}>
                <Text style={styles.modalSubmitBtnText}>Save Update</Text>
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
        onDismiss={() => setCustomAlert((prev: any) => ({ ...prev, visible: false }))}
      />
    </View>
  );
}

const createStyles = (colors: any, narrow: boolean) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  content: {
    padding: narrow ? spacing.md : spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: 40,
    width: '100%',
    maxWidth: 1120,
    alignSelf: 'center',
  },
  backBtn: {
    minHeight: 44,
    alignSelf: 'flex-start',
    justifyContent: 'center',
    marginBottom: spacing.sm,
  },
  backText: {
    ...typography.body,
    color: colors.accent,
    fontWeight: '600',
  },
  header: {
    marginBottom: spacing.lg,
  },
  title: {
    ...typography.h1,
    color: colors.text,
  },
  date: {
    ...typography.body,
    color: colors.textSecondary,
    marginTop: 4,
  },
  sectionTitle: {
    ...typography.h3,
    marginBottom: spacing.md,
    color: colors.text,
  },
  progressCard: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.lg,
    padding: narrow ? spacing.md : spacing.lg,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginBottom: spacing.md,
  },
  currentStatusBadge: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: borderRadius.full,
  },
  currentStatusText: {
    ...typography.caption,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  statusDescription: {
    ...typography.bodySmall,
    color: colors.textSecondary,
    flex: 1,
  },
  progressSteps: {
    flexDirection: narrow ? 'column' : 'row',
    gap: spacing.sm,
    justifyContent: 'space-between',
  },
  stepContainer: {
    flexDirection: narrow ? 'row' : 'column',
    alignItems: 'center',
    gap: spacing.sm,
    flex: narrow ? undefined : 1,
  },
  stepDot: {
    width: narrow ? 24 : 32,
    height: narrow ? 24 : 32,
    borderRadius: 16,
    backgroundColor: colors.surfaceLight,
    justifyContent: 'center',
    alignItems: 'center',
  },
  stepCheck: {
    color: colors.actionText,
    fontWeight: '700',
    fontSize: 15,
  },
  stepDotEmpty: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.textMuted,
  },
  stepLabel: {
    ...typography.caption,
    textAlign: narrow ? 'left' : 'center',
    color: colors.textSecondary,
    flexShrink: 1,
    fontSize: narrow ? 14 : 12,
  },
  stepLabelActive: {
    color: colors.accent,
    fontWeight: '600',
  },
  itemsCard: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.lg,
    padding: narrow ? spacing.md : spacing.lg,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  itemThumb: {
    width: 44,
    height: 44,
    borderRadius: borderRadius.md,
    marginRight: spacing.md,
    backgroundColor: colors.surfaceLight,
  },
  itemInfo: {
    flex: 1,
    marginRight: spacing.md,
  },
  itemName: {
    ...typography.body,
    fontWeight: '500',
    marginBottom: 2,
    color: colors.text,
  },
  itemQty: {
    ...typography.caption,
    color: colors.textSecondary,
  },
  itemPrice: {
    ...typography.body,
    fontWeight: '600',
    color: colors.text,
  },
  divider: {
    height: 1,
    backgroundColor: colors.border,
    marginVertical: spacing.md,
  },
  paymentRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: spacing.sm,
  },
  paymentLabel: {
    ...typography.body,
    color: colors.textSecondary,
  },
  paymentMethod: {
    ...typography.body,
    fontWeight: '500',
    color: colors.text,
  },
  addressCard: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.lg,
    padding: narrow ? spacing.md : spacing.lg,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  addressText: {
    ...typography.body,
    color: colors.textSecondary,
    marginBottom: 2,
  },
  trackingCard: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.lg,
    padding: narrow ? spacing.md : spacing.lg,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  trackItem: {
    flexDirection: 'row',
    marginBottom: spacing.md,
  },
  trackDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    marginRight: spacing.md,
    marginTop: 3,
  },
  trackContent: {
    flex: 1,
  },
  trackStatus: {
    ...typography.body,
    fontWeight: '600',
    marginBottom: 2,
    color: colors.text,
  },
  trackLocation: {
    ...typography.bodySmall,
    color: colors.accent,
    marginBottom: 2,
    fontWeight: '500',
  },
  trackNotes: {
    ...typography.bodySmall,
    color: colors.textSecondary,
    marginBottom: 2,
  },
  trackTime: {
    ...typography.caption,
    color: colors.textSecondary,
  },
  actionBtn: {
    padding: spacing.md,
    borderRadius: borderRadius.md,
    alignItems: 'center',
    marginTop: spacing.md,
  },
  cancelBtn: {
    backgroundColor: colors.danger + '20',
    borderWidth: 1,
    borderColor: colors.danger + '40',
  },
  cancelBtnText: {
    ...buttonLabelAlignment,
    ...typography.body,
    color: colors.danger,
    fontWeight: '600',
  },
  returnBtn: {
    backgroundColor: colors.warning + '20',
    borderWidth: 1,
    borderColor: colors.warning + '40',
  },
  returnBtnText: {
    ...buttonLabelAlignment,
    ...typography.body,
    color: colors.warning,
    fontWeight: '600',
  },
  updateBtn: {
    backgroundColor: colors.action,
  },
  updateBtnText: {
    ...buttonLabelAlignment,
    ...typography.body,
    color: colors.actionText,
    fontWeight: '600',
  },
  deleteBtn: {
    backgroundColor: colors.danger + '10',
    borderWidth: 1,
    borderColor: colors.danger + '40',
  },
  deleteBtnText: {
    ...buttonLabelAlignment,
    ...typography.body,
    color: colors.danger,
    fontWeight: '600',
  },
  errorContainer: {
    alignItems: 'center',
    padding: spacing.xxl,
  },
  errorTitle: {
    ...typography.h2,
    marginBottom: spacing.sm,
    color: colors.text,
  },
  errorSubtitle: {
    ...typography.body,
    color: colors.textSecondary,
    textAlign: 'center',
    marginBottom: spacing.lg,
  },
  backLink: { minHeight: 48, marginTop: spacing.xs, justifyContent: 'center', paddingHorizontal: spacing.md },
  errorBackBtn: {
    backgroundColor: colors.action,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: borderRadius.md,
  },
  errorBackBtnText: {
    ...buttonLabelAlignment,
    ...typography.body,
    color: colors.actionText,
    fontWeight: '600',
  },
  // Modal styles
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    flexGrow: 0,
    maxHeight: '100%',
    backgroundColor: colors.background,
    borderTopLeftRadius: borderRadius.xl,
    borderTopRightRadius: borderRadius.xl,
    ...Platform.select({
      web: {
        boxShadow: '0 -2px 10px rgba(0,0,0,0.1)',
      },
      default: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: -2 },
        shadowOpacity: 0.1,
        shadowRadius: 10,
        elevation: 5,
      },
    }),
  },
  modalTitle: {
    ...typography.h2,
    color: colors.text,
    marginBottom: spacing.lg,
    textAlign: 'center',
  },
  inputLabel: {
    ...typography.bodySmall,
    fontWeight: '600',
    color: colors.textSecondary,
    marginBottom: spacing.xs,
    marginTop: spacing.sm,
  },
  textInput: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: borderRadius.md,
    padding: spacing.md,
    color: colors.text,
    ...typography.body,
  },
  textArea: {
    minHeight: 80,
    textAlignVertical: 'top',
  },
  statusChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  statusChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: borderRadius.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  statusChipText: {
    ...typography.bodySmall,
    color: colors.text,
    fontWeight: '500',
  },
  modalActions: {
    flexDirection: 'row',
    marginTop: spacing.xl,
    gap: spacing.md,
  },
  modalCancelBtn: {
    flex: 1,
    padding: spacing.md,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCancelBtnText: {
    ...buttonLabelAlignment,
    ...typography.body,
    color: colors.text,
    fontWeight: '600',
  },
  modalSubmitBtn: {
    flex: 1,
    padding: spacing.md,
    borderRadius: borderRadius.md,
    backgroundColor: colors.action,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalSubmitBtnText: {
    ...buttonLabelAlignment,
    ...typography.body,
    color: colors.actionText,
    fontWeight: '600',
  },
});
