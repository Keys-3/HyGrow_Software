import { createHmac, timingSafeEqual } from 'node:crypto';
import { HttpError } from '../utils/errors.js';
import Razorpay from 'razorpay';
import { linkedAccountPattern } from './marketPayments.js';

export function createRazorpayCheckout({ key, secret, webhookSecret, routeEnabled = false, fetchImpl = fetch, sdk }) {
  if (!key || !secret) return undefined;
  const canSplit = routeEnabled === true && Boolean(webhookSecret);
  const orders = (sdk ?? new Razorpay({ key_id: key, key_secret: secret })).orders;
  const authorization = 'Basic ' + Buffer.from(key + ':' + secret).toString('base64');
  async function request(path, version = 'v1') {
    try {
      const response = await fetchImpl('https://api.razorpay.com/' + version + path, {
        method: 'GET', redirect: 'error', signal: AbortSignal.timeout(8000),
        headers: { Authorization: authorization, 'Content-Type': 'application/json' },
      });
      if (!response.ok) throw new Error('Razorpay request failed');
      return await response.json();
    } catch {
      throw new HttpError(502, 'Could not reach Razorpay. Check your payment status before trying again.');
    }
  }
  return {
    keyId: key,
    routeEnabled: canSplit,
    async verifyLinkedAccount(id, email) {
      if (!canSplit || !linkedAccountPattern.test(id)) throw new HttpError(409, 'Invalid Route account.');
      const account = await request('/accounts/' + id, 'v2');
      // The account API reports created/suspended. The reviewer separately
      // confirms the Route product activation in the merchant dashboard.
      if (account.id !== id || account.type !== 'route' || account.status !== 'created' ||
          typeof account.email !== 'string' || account.email.trim().toLowerCase() !== email.toLowerCase()) {
        throw new HttpError(409, 'Check the linked account status and the grower’s verified email in Razorpay.');
      }
    },
    async createOrder(id, amount, transfers) {
      if (!canSplit || !Number.isSafeInteger(amount) || amount < 100 ||
          !Array.isArray(transfers) || !transfers.length ||
          transfers.some(row => !linkedAccountPattern.test(row?.account) || row.currency !== 'INR' ||
            !Number.isSafeInteger(row.amount) || row.amount < 100) ||
          new Set(transfers.map(row => row.account)).size !== transfers.length ||
          transfers.reduce((sum, row) => sum + row.amount, 0) !== Math.round(amount * 4 / 5)) {
        throw new HttpError(409, 'A verified payout split is required for online payment.');
      }
      let order;
      let timeout;
      try {
        order = await Promise.race([
          orders.create({ amount, currency: 'INR', receipt: id, partial_payment: false, transfers }),
          new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error('Razorpay request timed out')), 10000); }),
        ]);
      } catch {
        throw new HttpError(500, 'Razorpay could not create the checkout order. Try again.');
      } finally {
        clearTimeout(timeout);
      }
      if (!/^order_[a-z0-9]+$/i.test(order?.id) || order.amount !== amount || order.currency !== 'INR' || order.receipt !== id) {
        throw new HttpError(500, 'Razorpay returned an invalid checkout order.');
      }
      if (!Array.isArray(order.transfers) || order.transfers.length !== transfers.length ||
          new Set(order.transfers.map(row => row.id)).size !== transfers.length ||
          !transfers.every(expected => order.transfers.some(row =>
            /^trf_[a-z0-9]+$/i.test(row.id) && row.source === order.id && row.status === 'created' &&
            row.recipient === expected.account && row.amount === expected.amount && row.currency === 'INR'))) {
        throw new HttpError(502, 'Razorpay did not confirm the complete payout split.');
      }
      return order;
    },
    verifyOrderSignature(orderId, body) {
      const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = body ?? {};
      if (!/^order_[a-z0-9]+$/i.test(String(orderId)) || razorpay_order_id !== orderId ||
          typeof razorpay_payment_id !== 'string' || !/^pay_[a-z0-9]+$/i.test(razorpay_payment_id) ||
          typeof razorpay_signature !== 'string' || !/^[a-f\d]{64}$/i.test(razorpay_signature)) {
        throw new HttpError(400, 'Invalid Razorpay payment details.');
      }
      const expected = createHmac('sha256', secret).update(orderId + '|' + razorpay_payment_id).digest();
      if (!timingSafeEqual(expected, Buffer.from(razorpay_signature, 'hex'))) throw new HttpError(400, 'Invalid payment signature.');
      return razorpay_payment_id;
    },
    async transferStatus(id, amount) {
      const transfer = await request('/transfers/' + encodeURIComponent(id));
      if (transfer.id !== id || transfer.currency !== 'INR' || transfer.amount !== amount) {
        throw new HttpError(409, 'Transfer does not match this payout.');
      }
      if (transfer.amount_reversed > 0 || ['reversed', 'partially_reversed'].includes(transfer.status)) return 'reversed';
      return ['processed', 'failed'].includes(transfer.status) ? transfer.status : 'pending';
    },
    async inspect(checkout, verifiedPaymentId) {
      if (checkout.gateway_id.startsWith('order_')) {
        const orderId = checkout.gateway_id;
        const amount = checkout.amount_paise;
        const paymentId = verifiedPaymentId ?? (await request('/orders/' + encodeURIComponent(orderId) + '/payments'))
          .items?.find(payment => payment.status === 'captured' && payment.amount === amount)?.id;
        if (!/^pay_[a-z0-9]+$/i.test(paymentId)) return { status: 'pending' };
        const payment = await request('/payments/' + encodeURIComponent(paymentId));
        if (payment.id !== paymentId || payment.order_id !== orderId || payment.status !== 'captured' ||
            payment.amount !== amount || payment.currency !== 'INR' || payment.amount_refunded !== 0) return { status: 'pending' };
        return { status: 'paid', paymentId };
      }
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
      if (!webhookSecret || !Buffer.isBuffer(body) || typeof signature !== 'string' || !/^[a-f\d]{64}$/i.test(signature)) {
        throw new HttpError(401, 'Invalid payment webhook signature.');
      }
      const expected = createHmac('sha256', webhookSecret).update(body).digest();
      if (!timingSafeEqual(expected, Buffer.from(signature, 'hex'))) throw new HttpError(401, 'Invalid payment webhook signature.');
      let event;
      try { event = JSON.parse(body.toString('utf8')); }
      catch { throw new HttpError(400, 'Invalid payment webhook.'); }
      if (['transfer.processed', 'transfer.failed', 'transfer.reversed', 'transfer.partially_reversed'].includes(event.event)) {
        return event.payload?.transfer?.entity?.id;
      }
      if (event.event === 'order.paid') return event.payload?.order?.entity?.id;
      if (!['payment_link.paid', 'payment_link.expired', 'payment_link.cancelled'].includes(event.event)) return undefined;
      return event.payload?.payment_link?.entity?.id;
    },
  };
}
