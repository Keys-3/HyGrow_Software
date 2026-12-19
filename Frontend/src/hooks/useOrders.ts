import type { CheckoutTerms } from '../utils/marketShop';
export interface OrderItem {
  id: string;
  order_id: string;
  seller_id: string;
  product_name: string;
  product_description?: string;
  quantity: number;
  unit: string;
  price_per_unit: number;
  total_price: number;
  listing_id?: string;
  created_at: string;
}

export interface OrderTracking {
  id: string;
  order_id: string;
  status: string;
  location?: string;
  notes?: string;
  updated_by?: string;
  created_at: string;
}

export interface Order {
  id: string;
  customer_id: string;
  seller_id?: string;
  status: 'pending' | 'confirmed' | 'processing' | 'out_for_delivery' | 'delivered' | 'cancelled' | 'returned';
  total_amount: number;
  charges?: CheckoutTerms;
  exempt_hsn?: string | null;
  shipping_address?: string;
  shipping_city?: string;
  shipping_state?: string;
  shipping_pincode?: string;
  notes?: string;
  created_at: string;
  updated_at: string;
  items?: OrderItem[];
  tracking?: OrderTracking[];
  payment_method?: 'COD' | 'UPI' | 'ONLINE' | 'Razorpay';
  grower_paise?: number;
  platform_paise?: number;
  payout_status?: 'manual' | 'pending' | 'processed' | 'failed' | 'reversed';
  reconciled_at?: string | null;
  transaction_id?: string;
}
