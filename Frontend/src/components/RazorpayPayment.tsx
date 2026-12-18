import { useEffect, useRef, useState } from 'react';
import { Linking, Platform, StyleSheet, Text, View } from 'react-native';
import { PressableScale } from './PressableScale';
import { captureAuthSession } from '../services/authHeaders';
import { requestCoolifyMarketplace } from '../services/coolifyMarketplace';
import { borderRadius, spacing, useThemeColors } from '../theme/theme';
import { money } from '../utils/marketShop';
import { openRazorpayWebCheckout } from '../services/razorpayWebCheckout';

type Payment = {
  id: string;
  amount: number;
  status: 'pending' | 'paid' | 'expired';
  url?: string;
  existing?: boolean;
  order_id?: string;
  currency?: 'INR';
  keyId?: string;
};

export function useRazorpayPayment(actorId: string | undefined, accountId: string | undefined, onPaid: () => void, loadPending = false) {
  const [payment, setPayment] = useState<Payment>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);
  const revision = useRef(0);

  useEffect(() => {
    if (!actorId || !loadPending) return;
    const controller = new AbortController();
    const current = captureAuthSession(actorId);
    void requestCoolifyMarketplace<{ payment: Payment | null }>('/payments/current', {
      authenticated: true, accountId, signal: controller.signal,
    }).then(result => {
      if (!controller.signal.aborted && current()) setPayment(result.payment ?? undefined);
    }).catch(() => {});
    return () => controller.abort();
  }, [actorId, accountId, loadPending]);

  useEffect(() => () => { revision.current++; }, [actorId, accountId]);

  async function submit(path: string, body?: unknown) {
    if (inFlight.current) return;
    const current = captureAuthSession(actorId);
    if (!current()) { setError('Sign in again to check the payment.'); return; }
    const requestRevision = revision.current;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await requestCoolifyMarketplace<Payment>(path, { method: 'POST', authenticated: true, accountId, body });
      if (!current() || requestRevision !== revision.current) return;
      if (result.status === 'paid') {
        setPayment(undefined);
        onPaid();
      } else if (result.status === 'expired') {
        setPayment(undefined);
        setError('This checkout expired. Review the current prices before starting again.');
      } else {
        setPayment(result);
        return result;
      }
    } catch (failure) {
      if (requestRevision === revision.current) setError(failure instanceof Error ? failure.message : 'Could not check the payment.');
    } finally {
      inFlight.current = false;
      if (requestRevision === revision.current) setBusy(false);
    }
  }
  async function open(checkout: Payment) {
    if (Platform.OS === 'web' && checkout.order_id && checkout.keyId && checkout.currency) {
      const scope = revision.current;
      const session = captureAuthSession(actorId);
      const current = () => scope === revision.current && session();
      if (!current()) return;
      try {
        await openRazorpayWebCheckout({
          key: checkout.keyId, order_id: checkout.order_id, amount: checkout.amount,
          currency: checkout.currency, name: 'HyGrow',
          handler: proof => {
            if (current()) void submit('/payments/' + checkout.id + '/verify', proof);
          },
          modal: { ondismiss: () => { if (current()) setError('Checkout closed. You can reopen it or check payment status.'); } },
        }, () => {
          if (current()) setError('Payment failed. Retry in Razorpay or check the payment status.');
        }, current);
      } catch (failure) {
        if (current()) setError(failure instanceof Error ? failure.message : 'Could not open Razorpay.');
      }
      return;
    }
    if (!checkout.url || !/^https:\/\/rzp\.io\//i.test(checkout.url)) {
      setError('Open this checkout in HyGrow on the web, or check its payment status here.');
      return;
    }
    void Linking.openURL(checkout.url).catch(() => setError('Could not open Razorpay. Try opening the payment link again.'));
  }
  return {
    payment, busy, error,
    start: async (body: unknown) => {
      const checkout = await submit(Platform.OS === 'web' ? '/payments/create-order' : '/payments', body);
      if (Platform.OS === 'web' && checkout?.order_id && !checkout.existing) await open(checkout);
    },
    check: () => payment && submit('/payments/' + payment.id + '/check'),
    open: () => { if (payment) void open(payment); },
  };
}

export function RazorpayPayment({ flow, onStart, disabled, primaryOnly = false }: {
  flow: ReturnType<typeof useRazorpayPayment>;
  onStart?: () => void;
  disabled?: boolean;
  primaryOnly?: boolean;
}) {
  const theme = useThemeColors();
  const { payment, busy, error } = flow;
  if (!payment && !onStart && !error) return null;
  return <View style={styles.group}>
    {payment && <Text accessibilityLiveRegion="polite" style={{ color: theme.textSecondary }}>
      {payment.existing ? 'Earlier checkout' : 'Payment pending'} · {money(payment.amount / 100)}. Return here after paying to check the result.
    </Text>}
    {!!error && <Text accessibilityRole="alert" style={{ color: theme.danger }}>{error}</Text>}
    {(payment || onStart) && <PressableScale accessibilityRole="button" disabled={disabled || busy}
      onPress={payment ? flow.open : onStart}
      style={[styles.button, { borderColor: theme.borderStrong, backgroundColor: primaryOnly || payment ? theme.action : theme.surfaceLight }]}>
      <Text style={{ color: primaryOnly || payment ? theme.actionText : theme.text, fontWeight: '700' }}>
        {payment ? 'Open Razorpay' : busy ? 'Preparing payment…' : 'Pay online with Razorpay'}
      </Text>
    </PressableScale>}
    {payment && <PressableScale accessibilityRole="button" disabled={busy} onPress={flow.check}
      style={[styles.button, { borderColor: theme.borderStrong }]}>
      <Text style={{ color: theme.text, fontWeight: '700' }}>{busy ? 'Checking payment…' : 'Check payment status'}</Text>
    </PressableScale>}
  </View>;
}

const styles = StyleSheet.create({
  group: { gap: spacing.xs },
  button: { minHeight: 44, paddingHorizontal: spacing.sm, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderRadius: borderRadius.md },
});
