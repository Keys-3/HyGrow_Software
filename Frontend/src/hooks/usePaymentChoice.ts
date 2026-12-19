import { useEffect, useState } from 'react';
import { paymentSettings, type Method } from '../services/paymentSettings';

// Apply the saved preference only on entry. A late response must never switch
// payment modes after the customer has chosen one or started placing an order.
export function usePaymentChoice(active: boolean, available: boolean, uid?: string) {
  const [preferred, setPreferred] = useState<Method>('cod');
  const [choice, setChoice] = useState<boolean>();
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    setChoice(undefined);
    setPreferred('cod');
    if (!active || !available || !uid) return;
    const controller = new AbortController();
    setLoading(true);
    void paymentSettings(undefined, controller.signal).then(data => {
      if (!controller.signal.aborted && data.online_available) setPreferred(data.method);
    }).catch(() => {
      // The customer can still choose a method if their preference is unavailable.
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [uid, available, active]);
  return {
    preferred, online: available && (choice ?? preferred !== 'cod'), setOnline: setChoice,
    loadingChoice: Boolean(available && active && uid && loading && choice === undefined),
  };
}
