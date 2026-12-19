import { requestCoolifyMarketplace } from './coolifyMarketplace';

export const paymentMethods = {
  cod: 'Cash on delivery',
  upi: 'UPI',
  card: 'Credit or debit card',
  netbanking: 'Netbanking',
  online: 'Choose in Razorpay',
} as const;
export type Method = keyof typeof paymentMethods;
export type PaymentSettings = {
  method: Method;
  payout: { status: 'none' | 'pending' | 'approved' | 'rejected'; account_hint: string; reason?: string };
  online_available: boolean;
};
export type PaymentChoice = { method: Method } | { account_id: string | null };

export function paymentSettings(change?: PaymentChoice, signal?: AbortSignal) {
  return requestCoolifyMarketplace<PaymentSettings>('/payment-settings', {
    authenticated: true, signal, ...(change && { method: 'PATCH', body: change }),
  });
}

// Keep all other available methods in Razorpay. HyGrow never sees the instrument details.
export function checkoutDisplay(method?: Method) {
  if (!method || !['upi', 'card', 'netbanking'].includes(method)) return undefined;
  return { display: {
    blocks: { preferred: { name: paymentMethods[method], instruments: [{ method }] } },
    sequence: ['block.preferred'],
    preferences: { show_default_blocks: true },
  } };
}

export function canPayOnline(web: boolean, actingForAnother: boolean, enabled: boolean, items: { online_payment?: boolean }[]) {
  return web && !actingForAnother && enabled && items.length > 0 && items.every(item => item.online_payment === true);
}
