import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { captureAuthSession } from '../services/authHeaders';
import { requestCoolifyMarketplace } from '../services/coolifyMarketplace';
import { useAccountWorkspace } from '../components/AccountWorkspace';
import useAppStore from '../store/useAppStore';
import type { Order, OrderItem, OrderTracking } from './useOrders';

export type CoolifyOrder = Omit<Order, 'items' | 'tracking'> & {
  items?: Omit<OrderItem, 'id'>[];
  tracking?: Omit<OrderTracking, 'id'>[];
};

const sellerNextStatus = {
  pending: 'confirmed', confirmed: 'processing', processing: 'out_for_delivery', out_for_delivery: 'delivered',
} as const;

export function coolifyOrderActions(order: CoolifyOrder, user: { id: string; role: string } | null, delegated = false) {
  if ((user?.role === 'farmer' && user.id === order.seller_id) ||
      (delegated && user?.role === 'customer' && user.id === order.customer_id)) {
    const nextStatus = sellerNextStatus[order.status as keyof typeof sellerNextStatus];
    return { nextStatus, canCancel: Boolean(nextStatus && order.status !== 'out_for_delivery' && order.payment_method !== 'Razorpay') };
  }
  return { nextStatus: undefined, canCancel: user?.role === 'customer' && user.id === order.customer_id && order.status === 'pending' && order.payment_method !== 'Razorpay' };
}

export default function useCoolifyOrders(orderId?: string | null) {
  const actor = useAppStore(state => state.user?.id);
  const workspace = useAccountWorkspace();
  const accountId = workspace?.account.id;
  const uid = accountId ?? actor;
  const scope = JSON.stringify([actor, uid, orderId]);
  const revision = useRef(0);
  const currentScope = useRef(scope);
  currentScope.current = scope;
  const [snapshot, setSnapshot] = useState<{ scope: string; orders: CoolifyOrder[]; loading: boolean; error: string | null }>();
  const visible = snapshot?.scope === scope ? snapshot : undefined;

  const fetchOrders = useCallback(async (background = false) => {
    const current = captureAuthSession(actor);
    if (!current()) {
      setSnapshot({ scope, orders: [], loading: false, error: 'Sign in again to load orders.' });
      return;
    }
    if (orderId === null) {
      setSnapshot({ scope, orders: [], loading: false, error: 'Order not found.' });
      return;
    }
    const request = ++revision.current;
    const isCurrent = () => currentScope.current === scope && revision.current === request && current();
    if (!background) setSnapshot(previous => ({ scope, orders: previous?.scope === scope ? previous.orders : [], loading: true, error: null }));
    try {
      const path = orderId ? `/orders/${encodeURIComponent(orderId)}` : '/orders';
      const result = await requestCoolifyMarketplace<{ orders?: CoolifyOrder[]; order?: CoolifyOrder }>(path, { authenticated: true, accountId });
      if (!isCurrent()) return;
      const orders = orderId ? (result.order ? [result.order] : []) : result.orders;
      if (!orders) throw new Error('Could not load orders. Try again.');
      setSnapshot({ scope, orders, loading: false, error: null });
    } catch (error) {
      if (isCurrent()) {
        setSnapshot(previous => ({
          scope, orders: previous?.scope === scope ? previous.orders : [], loading: false,
          error: error instanceof Error ? error.message : 'Could not load orders. Try again.',
        }));
      }
    }
  }, [orderId, scope, actor, accountId]);

  useFocusEffect(useCallback(() => {
    void fetchOrders();
    const timer = setInterval(() => void fetchOrders(true), 6000);
    return () => { clearInterval(timer); revision.current++; };
  }, [fetchOrders]));

  const updateOrderStatus = async (id: string, status: Order['status'], notes?: string) => {
    const current = captureAuthSession(actor);
    if (!current() || id !== orderId) throw new Error('This order is no longer open.');
    revision.current++;
    const result = await requestCoolifyMarketplace<{ order?: CoolifyOrder }>(`/orders/${encodeURIComponent(id)}/status`, {
      method: 'PATCH', body: { status, notes: notes?.trim() || undefined }, authenticated: true, accountId,
    });
    if (!current() || currentScope.current !== scope) throw new Error('Your sign-in session changed.');
    if (result.order?.id !== id) throw new Error('Could not update the order. Refresh and try again.');
    revision.current++;
    setSnapshot({ scope, orders: [result.order], loading: false, error: null });
  };

  return {
    orders: visible?.orders ?? [], loading: visible?.loading ?? Boolean(uid), error: visible?.error ?? null, fetchOrders,
    updateOrderStatus, cancelOrder: (id: string) => updateOrderStatus(id, 'cancelled'),
  };
}
