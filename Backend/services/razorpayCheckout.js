import { createHmac, timingSafeEqual } from 'node:crypto';
import { HttpError } from '../utils/errors.js';

export function createRazorpayCheckout({ key, secret, webhookSecret, fetchImpl = fetch }) {
  if (!key || !secret || !webhookSecret) return undefined;
  const authorization = 'Basic ' + Buffer.from(key + ':' + secret).toString('base64');
  async function request(path, body) {
    try {
      const response = await fetchImpl('https://api.razorpay.com/v1' + path, {
        method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(8000),
        headers: { Authorization: authorization, 'Content-Type': 'application/json' },
        ...(body && { body: JSON.stringify(body) }),
      });
      if (!response.ok) throw new Error('Razorpay request failed');
      return await response.json();
    } catch {
      throw new HttpError(502, 'Could not reach Razorpay. Check your payment status before trying again.');
    }
  }
  return {
    async create(id, amount, expiresAt) {
      const link = await request('/payment_links', {
        amount, currency: 'INR', reference_id: id, accept_partial: false,
        expire_by: Math.floor(expiresAt / 1000), description: 'HyGrow produce checkout',
        notify: { sms: false, email: false }, reminder_enable: false,
      });
      if (!/^plink_[a-z0-9]+$/i.test(link.id) || link.reference_id !== id || link.amount !== amount ||
          link.currency !== 'INR' || !/^https:\/\/rzp\.io\//i.test(link.short_url)) {
        throw new HttpError(502, 'Razorpay returned an invalid checkout link.');
      }
      return link;
    },
    async inspect(checkout) {
      const link = await request('/payment_links/' + encodeURIComponent(checkout.gateway_id));
      const amount = checkout.amount_paise;
      if (link.id !== checkout.gateway_id || link.reference_id !== checkout.id || link.amount !== amount || link.currency !== 'INR') {
        throw new HttpError(409, 'Payment details do not match this checkout.');
      }
      if (['expired', 'cancelled'].includes(link.status) && link.amount_paid === 0) return { status: 'expired' };
      if (link.status !== 'paid' || link.amount_paid !== amount) return { status: 'pending' };
      const paymentId = link.payments?.find(payment => payment.amount === amount)?.payment_id;
      if (!/^pay_[a-z0-9]+$/i.test(paymentId)) return { status: 'pending' };
      const payment = await request('/payments/' + encodeURIComponent(paymentId));
      if (payment.id !== paymentId || !link.order_id || payment.order_id !== link.order_id || payment.status !== 'captured' || payment.amount !== amount ||
          payment.currency !== 'INR' || payment.amount_refunded !== 0) return { status: 'pending' };
      return { status: 'paid', paymentId };
    },
    webhookId(body, signature) {
      if (!Buffer.isBuffer(body) || typeof signature !== 'string' || !/^[a-f\d]{64}$/i.test(signature)) {
        throw new HttpError(401, 'Invalid payment webhook signature.');
      }
      const expected = createHmac('sha256', webhookSecret).update(body).digest();
      if (!timingSafeEqual(expected, Buffer.from(signature, 'hex'))) throw new HttpError(401, 'Invalid payment webhook signature.');
      let event;
      try { event = JSON.parse(body.toString('utf8')); }
      catch { throw new HttpError(400, 'Invalid payment webhook.'); }
      if (!['payment_link.paid', 'payment_link.expired', 'payment_link.cancelled'].includes(event.event)) return undefined;
      return event.payload?.payment_link?.entity?.id;
    },
  };
}
