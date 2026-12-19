import type { checkoutDisplay } from './paymentSettings';

export type RazorpayProof = {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
};

type CheckoutOptions = {
  key: string;
  order_id: string;
  amount: number;
  currency: 'INR';
  name: string;
  config?: ReturnType<typeof checkoutDisplay>;
  handler: (proof: RazorpayProof) => void;
  modal: { ondismiss: () => void };
};

type Checkout = {
  open: () => void;
  on: (event: 'payment.failed', listener: () => void) => void;
};
type CheckoutConstructor = new (options: CheckoutOptions) => Checkout;

let sdk: Promise<CheckoutConstructor> | undefined;

function loadCheckout() {
  const browser = window as Window & { Razorpay?: CheckoutConstructor };
  if (browser.Razorpay) return Promise.resolve(browser.Razorpay);
  sdk ??= new Promise<CheckoutConstructor>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    const fail = () => {
      clearTimeout(timer);
      script.remove();
      sdk = undefined;
      reject(new Error('Could not load Razorpay Checkout. Try again.'));
    };
    const timer = setTimeout(fail, 12000);
    script.onload = () => {
      if (!browser.Razorpay) return fail();
      clearTimeout(timer);
      resolve(browser.Razorpay);
    };
    script.onerror = fail;
    document.head.append(script);
  });
  return sdk;
}

export async function openRazorpayWebCheckout(options: CheckoutOptions, onFailure: () => void, isCurrent: () => boolean) {
  const Razorpay = await loadCheckout();
  if (!isCurrent()) return;
  const checkout = new Razorpay(options);
  checkout.on('payment.failed', onFailure);
  checkout.open();
}
